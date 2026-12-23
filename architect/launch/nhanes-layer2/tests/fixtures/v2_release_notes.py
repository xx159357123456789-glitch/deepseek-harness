import duckdb, json
con = duckdb.connect('releases/v2.0.0/nhanes.duckdb', read_only=True)
tables = sorted(r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall())
row_counts = {t: con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0] for t in tables}
con.close()
rn = {
    "version": "v2.0.0",
    "source_staging": ".staging/nhanes_s1_work.duckdb (copied, not moved)",
    "tables_total": len(tables),
    "release_groups": 12,
    "dsii_dspi_note": "DSII (188552 rows) and DSPI (20235 rows) verified via pandas-aggregate mode (reduced_fidelity=true)",
    "ctas_tables_note": "AUXAR_I (51076 rows) and AUXTYM_I (8469 rows) imported via CTAS single-block",
    "encoding_policy": "DSDSUPP and other char columns: latin-1 passthrough at storage; decode as cp1252 for display",
    "rss_budget": "512 MiB task total RSS (A2-sampled)",
    "v1_to_v2_changes": "v1.0.0 had 133 tables (2017-2018 only); v2.0.0 expands to 1599 tables across 12 release groups",
    "known_limitations": [
        "DSDSUPP char column encoding ambiguity (latin-1 storage vs cp1252 display decode)",
        "DSII/DSPI verified at reduced fidelity (aggregate, not per-value)",
        "AUXAR_I/AUXTYM_I imported via CTAS single-block (not chunked; verified per-value pass)",
        "no public network endpoint; filesystem snapshot only",
    ],
    "current_switch": "releases/v2.0.0",
}
open('releases/v2.0.0/RELEASE_NOTES.json', 'w').write(json.dumps(rn, indent=2) + chr(10))
print(f'tables={len(tables)} total_rows={sum(row_counts.values())}')
