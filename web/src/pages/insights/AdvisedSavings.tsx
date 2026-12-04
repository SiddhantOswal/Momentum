export function AdvisedSavings() {
  return (
    <section className="cd c12" aria-labelledby="in-advised" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", columnGap: 40, rowGap: 16, alignItems: "center" }}>
      <div>
        <h2 className="t" id="in-advised" style={{ margin: 0 }}>Advised savings</h2>
        <div className="lb" style={{ marginTop: 4, fontSize: 15, lineHeight: 1.5 }}>
          Savings on this page are predicted for each lot before production. Plant records confirm the results after the run.
        </div>
      </div>
      <div>
        <h3 className="th" style={{ margin: "0 0 4px" }}>To confirm results at the plant</h3>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {["Plant outcomes recorded for each lot", "An approved comparison across similar production runs", "A line and a time window agreed with the plant"]
            .map((item) => <li key={item} className="in-ck"><i aria-hidden="true" />{item}</li>)}
        </ul>
      </div>
    </section>
  );
}
