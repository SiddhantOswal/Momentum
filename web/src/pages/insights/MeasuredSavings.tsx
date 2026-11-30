export function MeasuredSavings() {
  return (
    <section className="cd c12" aria-labelledby="in-measured" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", columnGap: 40, rowGap: 16, alignItems: "center" }}>
      <div>
        <h2 className="t" id="in-measured" style={{ margin: 0 }}>Measured savings are not on this page.</h2>
        <div className="lb" style={{ marginTop: 4, fontSize: 15 }}>Scrap and savings figures are modeled.</div>
      </div>
      <div>
        <h3 className="th" style={{ margin: "0 0 4px" }}>What a plant trial needs</h3>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {["Plant outcomes recorded for each lot", "An approved comparison across similar production runs", "A line and a time window agreed with the plant"]
            .map((item) => <li key={item} className="in-ck"><i aria-hidden="true" />{item}</li>)}
        </ul>
      </div>
    </section>
  );
}
