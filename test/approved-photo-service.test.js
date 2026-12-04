import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createApprovedPhotoService,PhotoClassificationRequestSchema} from '../src/google-cloud/approved-photo-service.js';
import {withDailyGeminiCallCap,readDailyGeminiCallCapConfig} from '../src/daily-gemini-call-cap.js';
import {createConfiguredServicePorts} from '../src/service-ports.js';
import {sanitizePhoto} from '../src/photo-sanitize.js';
import approvedPhotos from '../config/approved-photos.json' with {type:'json'};
import {exifSegment,jpeg as syntheticJpeg} from './fixtures/photos.js';

// Isolated storage/Gemini doubles. The JPEG is a test fixture, not photo evidence.
const jpeg=new Uint8Array(readFileSync(new URL('./fixtures/synthetic_POs/PO5_ClientB_scanned.jpg',import.meta.url)));
function setup({bytes=jpeg,served,corrupt=false,changedBefore=false,label='NONE',meterUnavailable=false,listingOnly=false,refuse}={}){
 const hash=createHash('sha256').update(bytes).digest('hex');let calls=0,reads=0;const requests=[];
 const inventory={bucket:'prepagent-hack-data',photos:Array.from({length:10},(_,i)=>({id:'photo-'+String(i+1).padStart(2,'0'),name:'photos/photos/good/good_'+String(i+1).padStart(3,'0')+'.jpg',generation:'1',size:bytes.length,sha256:hash,expectedLabel:'NONE'}))};
 const provider={generateJson:async(args)=>{calls++;requests.push(args);if(refuse)throw refuse;assert.equal(args.prompt.includes('expectedLabel'),false);args.onUsage?.({promptTokenCount:100,candidatesTokenCount:5});return {label};},generateContent:async()=>assert.fail('Unexpected provider method')};
 const gemini=meterUnavailable?withDailyGeminiCallCap(provider,readDailyGeminiCallCapConfig({}),{store:{scope:'shared-firestore-transaction',reserveAttempt:async()=>{throw Object.assign(new Error('outage'),{code:'GEMINI_USAGE_UNAVAILABLE'});}}}):provider;
 const service=createApprovedPhotoService({inventory,gemini:listingOnly?undefined:gemini,model:'test-provider-double',storage:{getMetadata:async({name})=>{reads++;return{name,generation:changedBefore?'2':'1',size:bytes.length,contentType:'image/jpeg'};},download:async({name,generation})=>{assert.equal(generation,'1');return{name,contentType:'image/jpeg',bytes:corrupt?new Uint8Array([1]):served??bytes};}}});
 return{service,requests,get calls(){return calls;},get reads(){return reads;}};
}
test('approved photo listing is generic and never exposes paths, ground-truth labels or image bytes',async()=>{
 const c=setup();const response=await c.service.list();assert.equal(response.photos.length,10);assert.equal(c.calls,0);assert.doesNotMatch(JSON.stringify(response),/gs:\/\/|expectedLabel|photos\/photos|generation/);
});
test('unknown IDs and arbitrary URI/provenance fields fail closed before paid calls',async()=>{
 const c=setup();assert.equal((await c.service.classify({photoId:'photo-99'})).ok,false);assert.equal(c.calls,0);assert.equal(c.reads,0);
 assert.equal(PhotoClassificationRequestSchema.safeParse({photoId:'photo-01',fileUri:'gs://elsewhere/file.jpg'}).success,false);
});
test('generation, content hash and JPEG structure are checked before classification',async()=>{
 for(const options of [{changedBefore:true},{corrupt:true},{bytes:new Uint8Array([1,2,3])}]){const c=setup(options);assert.equal((await c.service.classify({photoId:'photo-01'})).ok,false);assert.equal(c.calls,0);}
});
test('one metered classification returns only validated actual label and honest provenance',async()=>{
 const c=setup({label:'CRACK'});const r=await c.service.classify({photoId:'photo-01'});assert.equal(r.ok,true);assert.equal(r.label,'CRACK');assert.equal(c.calls,1);assert.equal(c.reads,1);assert.match(r.provenance,/^Owner-approved reference photo; not a calibrated factory quality assessment\.$/);assert.equal(r.modelUsage.promptTokenCount,100);assert.equal(r.expectedLabel,undefined);assert.equal(r.confidence,undefined);
});
test('unsupported output never produces success or retries',async()=>{
 const c=setup({label:'OTHER'});assert.equal((await c.service.classify({photoId:'photo-01'})).ok,false);assert.equal(c.calls,1);
});
test('classification sends the verified bytes inline, without metadata, object name or folder label',async()=>{
 const bytes=syntheticJpeg({extra:[exifSegment('GPS 18.52 73.85')]});const c=setup({bytes,label:'WARP'});
 assert.equal((await c.service.classify({photoId:'photo-01'})).ok,true);
 const [request]=c.requests;
 assert.equal(request.fileUri,undefined);
 assert.deepEqual(request.inlineData,sanitizePhoto(bytes).bytes);
 assert.equal(Buffer.from(request.inlineData).includes('GPS'),false);
 assert.doesNotMatch(JSON.stringify({...request,inlineData:undefined}),/gs:\/\/|photos\/photos|good_0/);
});
test('each image is served with metadata removed, after its generation and hash checks',async()=>{
 const bytes=syntheticJpeg({extra:[exifSegment('GPS 18.52 73.85')]});const c=setup({bytes});
 const image=await c.service.image({photoId:'photo-01'});
 assert.deepEqual(image,{ok:true,contentType:'image/jpeg',bytes:syntheticJpeg()});
 await c.service.image({photoId:'photo-01'});await c.service.classify({photoId:'photo-01'});
 assert.equal(c.reads,1,'a verified photo is read from storage once');
});
test('a changed, corrupted or unreadable object is never served',async()=>{
 for(const options of [{changedBefore:true},{corrupt:true},{bytes:new Uint8Array([0xff,0xd8,0xff,1,2,3,4,5,6,7,8,9])}]){
  const c=setup(options);const image=await c.service.image({photoId:'photo-01'});
  assert.equal(image.ok,false);assert.equal(image.error.code,'SERVICE_UNAVAILABLE');assert.equal(image.bytes,undefined);
  assert.doesNotMatch(JSON.stringify(image),/photos\/photos|good_|NONE/);
 }
});
test('an object of the right size with other contents is refused by its hash, served or classified', async () => {
 const other = Uint8Array.from(jpeg); other[other.length - 3] ^= 0xff;
 const c = setup({ served: other });
 assert.equal((await c.service.image({ photoId: 'photo-01' })).ok, false);
 assert.equal((await c.service.classify({ photoId: 'photo-01' })).ok, false);
 assert.equal(c.calls, 0);
});

test('an unknown photo has no image and reads nothing',async()=>{
 const c=setup();assert.equal((await c.service.image({photoId:'photo-99'})).status,404);assert.equal(c.reads,0);
});
test('listing and images need no model; classification is then not offered',async()=>{
 const c=setup({listingOnly:true});const list=await c.service.list();
 assert.deepEqual(list.photos[2],{id:'photo-03',label:'Approved photo 3',imageUrl:'/evidence/approved-photos/photo-03/image'});
 assert.equal(new Set(list.photos.map(p=>p.imageUrl)).size,10);
 assert.equal((await c.service.image({photoId:'photo-03'})).ok,true);
 assert.equal(c.service.classify,undefined);
 const env={PROJECT_ID:'prepagent-hack',BUCKET:'prepagent-hack-data',USTAAD_SYNTHETIC_ONLY:'true',USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION:'true'};
 const {availability}=createConfiguredServicePorts({env,modelConfig:{modelCallsEnabled:false,testModel:'test',location:'asia-south1'}});
 assert.deepEqual([availability.getApprovedPhotos,availability.getApprovedPhotoImage,availability.classifyApprovedPhoto],[true,true,false]);
});
test('a blocked photo says it was not checked',async()=>{
 const c=setup({refuse:Object.assign(new Error('blocked'),{code:'GEMINI_SAFETY_BLOCKED'})});
 const r=await c.service.classify({photoId:'photo-01'});
 assert.equal(r.error.message,'Gemini blocked this photo, so it was not checked. Try another photo.');
});
test('no response carries an object name, a generation or an expected label',async()=>{
 const c=setup({label:'CRACK'});
 const responses=[await c.service.list(),await c.service.classify({photoId:'photo-01'}),await c.service.image({photoId:'photo-99'})];
 for(const photo of approvedPhotos.photos){
  for(const secret of [photo.name,photo.name.split('/').at(-1),photo.generation,'expectedLabel']) assert.equal(JSON.stringify(responses).includes(secret),false,secret);
 }
});
test('counter outage blocks the provider and no per-process fallback exists in hackathon mode',async()=>{
 const c=setup({meterUnavailable:true});const r=await c.service.classify({photoId:'photo-01'});assert.equal(r.ok,false);assert.equal(c.calls,0);assert.equal(r.error.code,'SERVICE_UNAVAILABLE');
 const env={PROJECT_ID:'prepagent-hack',BUCKET:'prepagent-hack-data',USTAAD_AUTHORIZATION_MODE:'HACKATHON_DEMO',USTAAD_SYNTHETIC_ONLY:'true',USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION:'true',USTAAD_ENABLE_LIVE_MODEL_CALLS:'true'};
 const ports=createConfiguredServicePorts({env,modelConfig:{modelCallsEnabled:true,testModel:'test',location:'asia-south1'}});assert.equal(ports.availability.classifyApprovedPhoto,false);
});

test("approved photos need their switch and approved-documents mode, in any sign-in mode", () => {
  const env = {
    PROJECT_ID: "prepagent-hack", BUCKET: "prepagent-hack-data", USTAAD_SYNTHETIC_ONLY: "true",
    USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION: "true", USTAAD_ENABLE_LIVE_MODEL_CALLS: "true",
    USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
    GEMINI_BUDGET_LIMITS: JSON.stringify({
      pool: "live", dayLimit: 300, sessionDayLimit: 40, ipDayLimit: 120, minuteLimit: 20, sessionMinuteLimit: 6,
    }),
  };
  const modelConfig = { modelCallsEnabled: true, testModel: "test", location: "asia-south1" };
  const available = (patch) => createConfiguredServicePorts({ env: { ...env, ...patch }, modelConfig }).availability.classifyApprovedPhoto;
  for (const mode of [{ USTAAD_AUTH_MODE: "FIREBASE_SESSION" }, { USTAAD_AUTHORIZATION_MODE: "HACKATHON_DEMO" }, {}]) {
    assert.equal(available(mode), true);
    assert.equal(available({ ...mode, USTAAD_SYNTHETIC_ONLY: "false" }), false);
    assert.equal(available({ ...mode, USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION: "false" }), false);
  }
});
