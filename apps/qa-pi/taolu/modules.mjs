var TAOLU_MODULE_GROUPS = { clinical: "临床", omics: "组学", scheme: "方案", misc: "其他调研" };
var TAOLU_MODULES = [{ id: "gbd", group: "clinical", label: "GBD 数据库", knowledgeSource: "部署 GBD 分类工作簿 + PubMed", skills: ["gbd"], tools: ["taolu_gbd_feasibility"] }, { id: "qa", group: "scheme", label: "方案答疑", knowledgeSource: "飞书答疑库(43) + 飞书表型库(181) + 飞书表型查重", skills: ["scheme-qa-workflow", "question-extraction", "intent-triage", "knowledge-base-qa", "research-ticket", "phenotype-gene-source"], tools: ["qa_answer", "qa_triage", "qa_phenotype_source", "qa_knowledge"] }, { id: "phenotype", group: "scheme", label: "表型推荐", knowledgeSource: "表型查重快照（assets/taolu/phenotypes/）+ 飞书表型库正本", skills: ["phenotype-recommendation"], tools: [] }, { id: "bibliometrics", group: "misc", label: "文献计量", knowledgeSource: "PubMed", skills: ["literature"], tools: ["taolu_literature_decompose_topic", "taolu_literature_expand_plan", "taolu_literature_execute_query"] }, { id: "scheme-design", group: "scheme", label: "方案设计", knowledgeSource: "assets/scheme/templates/ 46 份模板", skills: ["scheme-design"], tools: [] }, { id: "network-pharmacology", group: "omics", label: "网络药理", knowledgeSource: "部署网络药理资产（TAOLU_NETPHARM_DATA_ROOT）", skills: ["network-pharmacology"], tools: ["taolu_network_pharmacology_feasibility"] }, { id: "geo", group: "omics", label: "GEO 数据", knowledgeSource: "NCBI GEO 实时查询", skills: ["geo"], tools: ["taolu_geo_feasibility"] }, { id: "mimic", group: "clinical", label: "MIMIC 可行性", knowledgeSource: "部署 MIMIC-IV PostgreSQL（MIMIC_PG_*）", skills: ["mimic"], tools: ["taolu_mimic_cohort_feasibility"] }, { id: "faers", group: "clinical", label: "FAERS 信号", knowledgeSource: "部署 FAERS PostgreSQL（FAERS_PG_*）", skills: ["faers"], tools: ["taolu_faers_signal_precheck"] }, { id: "mr", group: "omics", label: "孟德尔随机化", knowledgeSource: "候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR）", skills: ["mr"], tools: ["taolu_mr_catalog_search"] }, { id: "cohort-dictionary", group: "clinical", label: "队列变量字典", knowledgeSource: "CHARLS/CLHLS 变量字典目录（TAOLU_COHORT_DICT_DIR）", skills: ["cohort-dictionary"], tools: ["taolu_cohort_variable_search"] }, { id: "nhanes", group: "clinical", label: "NHANES 变量字典", knowledgeSource: "NHANES 变量字典 JSON（TAOLU_NHANES_DICT_PATH）", skills: ["nhanes"], tools: ["taolu_nhanes_dictionary_lookup"] }];
var TAOLU_MODULE_IDS = TAOLU_MODULES.map((module) => module.id);
var TAOLU_SKILL_MODULES = Object.fromEntries(TAOLU_MODULES.flatMap((module) => module.skills.map((skill) => [skill, module.id])));
var VALID_IDS = TAOLU_MODULE_IDS.join(", ");
var USE_ALL = "Use /modules all to select every module.";
function isModuleId(value) {
  return TAOLU_MODULE_IDS.includes(value);
}
function taoluModule(id) {
  const module = TAOLU_MODULES.find((candidate) => candidate.id === id);
  if (module === void 0) throw new Error(`unknown taolu module "${id}"`);
  return module;
}
function sameModuleSelection(left, right) {
  return left.length === right.length && left.every((id) => right.includes(id));
}
function everyModuleSelected(selected) {
  return TAOLU_MODULE_IDS.every((id) => selected.includes(id));
}
function parseModuleSelection(rawInput) {
  const text = rawInput.trim();
  if (text === "") {
    return { kind: "error", text: `No module id was given. Valid ids: ${VALID_IDS}. ${USE_ALL}` };
  }
  if (text === "all") return { kind: "ok", modules: [...TAOLU_MODULE_IDS] };
  const requested = text.split(",").map((part) => part.trim());
  const unknown = requested.filter((part) => !isModuleId(part));
  if (unknown.length > 0) {
    const named = unknown.map((part) => `"${part}"`).join(", ");
    return { kind: "error", text: `${named} ${unknown.length === 1 ? "is not a module id" : "are not module ids"}. Valid ids: ${VALID_IDS}. ${USE_ALL}` };
  }
  return { kind: "ok", modules: TAOLU_MODULE_IDS.filter((id) => requested.includes(id)) };
}
function renderModuleRow(module) {
  const tools = module.tools.length === 0 ? "none" : module.tools.join(", ");
  return `- ${module.label} (${module.id}): knowledge source ${module.knowledgeSource}; skills ${module.skills.join(", ")}; tools ${tools}.`;
}
var SECTION_INTRO = "This session is scoped to the research modules checked below.";
var SECTION_RESTRICTION = "Answer only from the knowledge sources, skills, and tools listed above. A module that is not listed is out of scope: its data and conclusions are not grounds for an answer, its skills must not be loaded, and its tools must not be called. The tool catalog itself is not reduced by this scope, so a tool being available there does not put it in scope.";
function renderModuleSection(selected) {
  if (everyModuleSelected(selected)) return "";
  const rows = TAOLU_MODULES.filter((module) => selected.includes(module.id)).map(renderModuleRow);
  return [SECTION_INTRO, rows.join("\n"), SECTION_RESTRICTION].filter((part) => part !== "").join("\n\n");
}
export { TAOLU_MODULES, TAOLU_MODULE_GROUPS, TAOLU_MODULE_IDS, TAOLU_SKILL_MODULES, everyModuleSelected, parseModuleSelection, renderModuleSection, sameModuleSelection, taoluModule };
