/**
 * Row shapes of the exported catalog snapshot `assets/topic/catalog-snapshot.json`.
 *
 * The snapshot file (format `dsh-taolu/catalog-snapshot@1`) carries one table
 * per key of its `tables` object, and each table mirrors one SQLite table of
 * the upstream topic recommender 1:1, column for column, in column order.
 * These interfaces type one row of each table. Every column name and type is
 * measured across all rows of the current export (142 catalog routes, 7888
 * disease-evidence rows, 1167 department-disease rows), not transcribed from
 * upstream documentation.
 *
 * The same module hosts the type side of the recommendation domain model
 * ported from the upstream `topic_recommender` Python package under plan
 * `architect/plans/MIG-TOPIC-REC-001.json`: the request/card/result
 * contracts, mirroring the upstream `models.py` declarations field for
 * field so a reader can diff the port against the Python source. The row
 * interfaces above are the frozen measured shapes. The runtime side — the
 * label maps and the route/AI tag-term tables — lives in `./engine.ts`
 * beside its only consumer, keeping this module types-only.
 *
 * @module
 */

/**
 * One row of the snapshot's `catalog_routes` table (the route catalog, 42
 * columns). Business strings — category names, price text, talking points —
 * are deployment data, not UI copy, and keep the upstream wording.
 */
export interface CatalogRouteRow {
  /** Record id of the route in the upstream system, such as `recve7nX85LNUU`. */
  readonly source_record_id: string
  /** First category level, such as `转录组`. */
  readonly category1: string
  /** Second category level; repeats `category1` in the current export. */
  readonly category2: string
  /** Method-first highlight line of the route. */
  readonly method_highlight: string
  /** Route family id, such as `geo_bulk`. */
  readonly route_family: string
  /** JSON array string naming the data-quality items the route requires. */
  readonly data_quality_requirements_json: string
  /** Sale state, such as `active` or `inactive`. */
  readonly sale_status: string
  /** Promotion flag: `1` promoted, `0` not; a number, not a string. */
  readonly is_promoted: number
  /** Displayed price text, such as `3.8W`. */
  readonly price: string
  /** Displayed delivery time, such as `2个月`. */
  readonly delivery_cycle: string
  /** Campaign the route is currently attached to, or empty. */
  readonly activity: string
  /** Template tag carried over from the legacy sheet. */
  readonly legacy_template_tag: string
  /** ISO timestamp of the sync that produced this row. */
  readonly synced_at: string
  /** Recommended talking point for consultants; often empty. */
  readonly recommended_talking_point: string
  /** PubMed ids that back the route, `+`-joined; often empty. */
  readonly reference_pmid: string
  /** Title of the benchmark paper the route is modeled on. */
  readonly benchmark_title: string
  /** Storyline of the benchmark paper. */
  readonly benchmark_storyline: string
  /** Route elements a customer may replace without breaking the design. */
  readonly replaceable_elements: string
  /** Conditions the customer's input must fit for the route to apply. */
  readonly input_fit_conditions: string
  /** Innovation notes that justify the route's novelty. */
  readonly innovation_notes: string
  /** Talking point phrased for professional readers. */
  readonly professional_talking_point: string
  /** Talking point phrased for non-specialist readers. */
  readonly lay_talking_point: string
  /** Boundary where the route stops being feasible. */
  readonly feasibility_boundary: string
  /** Benchmark curation state; often empty. */
  readonly benchmark_status: string
  /** Positioning label used in the catalog. */
  readonly positioning_label: string
  /** Topic-value remark. */
  readonly topic_value: string
  /** Upsell guidance for consultants. */
  readonly upsell_guidance: string
  /** Internal risk remark not shown to customers. */
  readonly internal_risk: string
  /** Journal names the route's benchmarks appear in, `+`-joined. */
  readonly journal: string
  /** Impact factors matching `journal`, `+`-joined, such as `4.1+11.2`. */
  readonly impact_factor: string
  /** Impact-factor band label, such as `4分起`. */
  readonly score_band: string
  /** Data type the route works on, such as `生信`. */
  readonly data_type: string
  /** Whether a service-assurance promise applies, such as `是`/`否`. */
  readonly service_assurance: string
  /** Proposal header text for generated proposals. */
  readonly proposal_header: string
  /** Entry-tier offer info. */
  readonly basic_tier_info: string
  /** Customer-facing communication text. */
  readonly customer_communication: string
  /**
   * Ranking score the upstream recommender assigns; `null` when unranked.
   * The upstream column is nullable even though the current export contains
   * no null.
   */
  readonly solution_score: number | null
  /** Priority recommendation mark; often empty. */
  readonly priority_recommend: string
  /** Display order of the route in the catalog; a number, not a string. */
  readonly catalog_order: number
  /** Member price text, separate from `price`. */
  readonly member_price: string
  /** Display name overriding the raw route name; often empty. */
  readonly display_name: string
  /** JSON array string of route tags. */
  readonly route_tags_json: string
}

/**
 * One row of the snapshot's `disease_evidence` table: which diseases have
 * literature evidence for which route family, per the upstream audit.
 */
export interface DiseaseEvidenceRow {
  /** Disease name in Chinese, matching the customer-facing wording. */
  readonly disease: string
  /** Route family the evidence applies to, such as `faers_adverse_event`. */
  readonly route_family: string
  /** Evidence level assigned by the audit, such as `candidate`. */
  readonly evidence_level: string
  /** Audit remark, such as a note that full text is still needed. */
  readonly note: string
  /** Audit or import that produced the row, such as `disease_audit`. */
  readonly source: string
  /** ISO timestamp of the last update. */
  readonly updated_at: string
}

/**
 * One row of the snapshot's `department_diseases` table: which diseases a
 * department's consultants ask about, with a rank.
 */
export interface DepartmentDiseaseRow {
  /** Department name in Chinese, such as `乳腺外科`. */
  readonly department: string
  /** Disease name in Chinese, such as `三阴性乳腺癌`. */
  readonly disease: string
  /** Rank of the disease within the department; a number, not a string. */
  readonly priority: number
  /** Import that produced the row, such as `geo_verified_full`. */
  readonly source: string
  /** ISO timestamp of the last update. */
  readonly updated_at: string
}

/**
 * Domain route, mirroring the upstream `CatalogRoute` dataclass in
 * `topic_recommender/database.py` field for field: one recommendable catalog
 * entry with its `*_json` columns already parsed into arrays.
 */
export interface CatalogRoute {
  /** Record id of the route in the upstream system, such as `recve7nX85LNUU`. */
  readonly source_record_id: string
  /** First category level, such as `转录组`. */
  readonly category1: string
  /** Second category level; repeats `category1` for most rows. */
  readonly category2: string
  /** Method-first highlight line of the route. */
  readonly method_highlight: string
  /** Route family id, such as `geo_bulk`. */
  readonly route_family: string
  /** Parsed `data_quality_requirements_json`: the data items the route requires. */
  readonly data_quality_requirements: readonly string[]
  /** Sale state, such as `active` or `inactive`. */
  readonly sale_status: string
  /** Parsed `is_promoted` flag: the route is marked as a refreshed offer. */
  readonly is_promoted: boolean
  /** Displayed price text, such as `3.8W` or a `2.8，3.8，4.8，5.8W` ladder. */
  readonly price: string
  /** Member price text, separate from `price`; often empty. */
  readonly member_price: string
  /** Displayed delivery time, such as `2个月`. */
  readonly delivery_cycle: string
  /** Campaign the route is currently attached to, or empty. */
  readonly activity: string
  /** Template tag carried over from the legacy sheet. */
  readonly legacy_template_tag: string
  /** ISO timestamp of the sync that produced this row. */
  readonly synced_at: string
  /** Display name overriding the raw route name; often empty. */
  readonly display_name: string
  /** Parsed `route_tags_json`: free-form tags attached to the route. */
  readonly route_tags: readonly string[]
  /** Recommended talking point for consultants; often empty. */
  readonly recommended_talking_point: string
  /** PubMed ids that back the route, `+`-joined; often empty. */
  readonly reference_pmid: string
  /** Title of the benchmark paper the route is modeled on. */
  readonly benchmark_title: string
  /** Storyline of the benchmark paper. */
  readonly benchmark_storyline: string
  /** Route elements a customer may replace without breaking the design. */
  readonly replaceable_elements: string
  /** Conditions the customer's input must fit for the route to apply. */
  readonly input_fit_conditions: string
  /** Innovation notes that justify the route's novelty. */
  readonly innovation_notes: string
  /** Proposal header text for generated proposals. */
  readonly proposal_header: string
  /** Entry-tier offer info. */
  readonly basic_tier_info: string
  /** Talking point phrased for professional readers. */
  readonly professional_talking_point: string
  /** Talking point phrased for non-specialist readers. */
  readonly lay_talking_point: string
  /** Customer-facing communication text. */
  readonly customer_communication: string
  /** Boundary where the route stops being feasible. */
  readonly feasibility_boundary: string
  /** Benchmark curation state; the current export is empty for every row. */
  readonly benchmark_status: string
  /** Positioning label used in the catalog. */
  readonly positioning_label: string
  /** Topic-value remark. */
  readonly topic_value: string
  /** Upsell guidance for consultants. */
  readonly upsell_guidance: string
  /** Internal risk remark not shown to customers. */
  readonly internal_risk: string
  /** Journal names the route's benchmarks appear in, `+`-joined. */
  readonly journal: string
  /** Impact factors matching `journal`, `+`-joined, such as `4.1+11.2`. */
  readonly impact_factor: string
  /** Impact-factor band label, such as `4分起`. */
  readonly score_band: string
  /** Data type the route works on, such as `生信`. */
  readonly data_type: string
  /** Whether a service-assurance promise applies, such as `是`/`否`. */
  readonly service_assurance: string
  /** Ranking score the upstream recommender assigns; `null` when unranked. */
  readonly solution_score: number | null
  /** Priority recommendation mark, such as `推荐`; often empty. */
  readonly priority_recommend: string
  /** Display order of the route in the catalog. */
  readonly catalog_order: number
}

/**
 * Domain disease-evidence row, mirroring the four columns
 * `CatalogDatabase.list_disease_evidence` selects upstream.
 */
export interface DiseaseEvidence {
  /** Disease name in Chinese, matching the customer-facing wording. */
  readonly disease: string
  /** Route family the evidence applies to, such as `faers_adverse_event`. */
  readonly route_family: string
  /** Evidence level: `hold`, `candidate`, or `approved`. */
  readonly evidence_level: string
  /** Audit remark carried with the row. */
  readonly note: string
}

/**
 * Domain department-disease row, mirroring the three columns
 * `CatalogDatabase.list_department_diseases` selects upstream.
 */
export interface DepartmentDisease {
  /** Department name in Chinese. */
  readonly department: string
  /** Disease name in Chinese. */
  readonly disease: string
  /** Highest priority across sources for this department and disease. */
  readonly priority: number
}

/** Intent of the recommendation request; accepted but unused by the engine, as upstream. */
export type RecommendationIntent = 'clinical' | 'bioinformatics' | 'ai' | 'unspecified'

/** Structured MVP route type requested by the caller; empty means no preference. */
export type MvpRouteType = '' | 'single_drug_signal' | 'multi_drug_soc' | 'multi_drug_timeline'

/**
 * Terminal mode of a recommendation result: the seven upstream outcomes, from
 * a normal Top3 to each honest guidance state.
 */
export type RecommendationMode =
  | 'routine_recommendation'
  | 'needs_data_confirmation'
  | 'needs_budget_confirmation'
  | 'needs_manual_consultation'
  | 'needs_catalog_completion'
  | 'needs_disease_library'
  | 'needs_disease_confirmation'

/**
 * One recommendation request, mirroring the upstream pydantic
 * `RecommendationRequest` in `topic_recommender/models.py` field for field.
 * Callers pass already-validated fields: the upstream model strips text,
 * sorts and dedupes `data_quality_flags`, and dedupes the drug lists before
 * the engine runs, and this library trusts that normalization like the
 * upstream engine does.
 */
export interface RecommendationRequest {
  /** Department name in Chinese, or empty when unknown. */
  readonly department: string
  /** Standard disease name(s); `、`/`,`/`和`-separated when several. */
  readonly disease: string
  /** Request intent; the engine accepts but ignores it, as upstream. */
  readonly intent: RecommendationIntent
  /** Free-text direction the customer asked for, such as `单细胞`. */
  readonly direction_hint: string
  /** Target impact factor the customer aims at, or `null`. */
  readonly target_if: number | null
  /** Customer budget in 万元, or `null`. */
  readonly budget_w: number | null
  /** Whether the customer owns data, or `null` when unknown. */
  readonly has_own_data: boolean | null
  /** Confirmed data-quality flags; sorted and deduped by the upstream model. */
  readonly data_quality_flags: readonly string[]
  /** Customer's original message text. */
  readonly customer_message: string
  /** Restrict output to the legacy FAERS MVP whitelist contract. */
  readonly mvp_only: boolean
  /** Structured MVP route type requested. */
  readonly mvp_route_type: MvpRouteType
  /** Study drugs for MVP scenarios, deduped by the upstream model. */
  readonly study_drugs: readonly string[]
  /** Comparison drugs for MVP scenarios, deduped by the upstream model. */
  readonly comparison_drugs: readonly string[]
  /** Target adverse event for MVP scenarios. */
  readonly target_event: string
  /** Target SOC for MVP scenarios. */
  readonly target_soc: string
}

/** One Top3 card, mirroring the upstream `RecommendationCard` model. */
export interface RecommendationCard {
  /** 1-based rank in the result. */
  readonly rank: number
  /** Disease the card was matched against. */
  readonly disease: string
  /** Catalog name of the route; `category2` unless it is `未分类`. */
  readonly route_name: string
  /** Method-first highlight line of the route. */
  readonly method_highlight: string
  /** Route family id, such as `geo_bulk`. */
  readonly route_family: string
  /** Price text: the budget-matched tier when a budget was given. */
  readonly price: string
  /** Displayed delivery time. */
  readonly delivery_cycle: string
  /** Campaign the route is attached to, or empty. */
  readonly activity: string
  /** Data-quality requirements, human-labeled via `quality_flag_label` from the engine module. */
  readonly data_quality_requirements: readonly string[]
  /** PubMed ids that back the route, `+`-joined; often empty. */
  readonly reference_pmid: string
  /** Business reason text assembled from catalog facts. */
  readonly recommendation_reason: string
  /** Customer-facing talking point. */
  readonly customer_talking_point: string
  /** Rendered customer solution for formal/structured output, else empty. */
  readonly customer_solution: string
  /** Rendered operator solution for formal/structured output, else empty. */
  readonly operator_solution: string
}

/** A full recommendation outcome, mirroring the upstream `RecommendationResult`. */
export interface RecommendationResult {
  /** Terminal mode of this result. */
  readonly mode: RecommendationMode
  /** Catalog source the result was served from, such as `feishu`. */
  readonly catalog_source: string
  /** Standing disclaimer text tied to the catalog source. */
  readonly notice: string
  /** Honest guidance text; explains what is missing when no cards are returned. */
  readonly guidance: string
  /** Up to three ranked cards; empty unless `mode` is `routine_recommendation`. */
  readonly cards: readonly RecommendationCard[]
}
