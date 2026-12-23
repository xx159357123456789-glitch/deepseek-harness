import { z } from "zod";
var TAOLU_RESEARCH_REPORT_TOOL_NAME = "taolu_research_report";
var TAOLU_RESEARCH_REPORT_META_VERSION = 1;
var TAOLU_RESEARCH_LIBRARIES = ["gbd", "bibliometrics", "geo", "nhanes", "mr", "mimic", "faers", "tcga"];
var WIRE_BOUNDS = { topic: 200, libraries: 8, evidenceCount: 9999, summary: 500, reason: 300, conclusion: 1e3, limitationItems: 8, limitationChars: 300, envelopeBytes: 64 * 1024 };
var MAX_REPORT_ENVELOPE_BYTES = WIRE_BOUNDS.envelopeBytes;
var libraryStatusSchema = z.enum(["完成", "部分完成", "失败", "未执行"]);
var REASON_REQUIRED_STATUSES = new Set(["失败", "未执行"]);
var libraryFindingSchema = z.object({ library: z.enum(TAOLU_RESEARCH_LIBRARIES), status: libraryStatusSchema, evidenceCount: z.number().int().min(0).max(WIRE_BOUNDS.evidenceCount), summary: z.string().min(1).max(WIRE_BOUNDS.summary), reason: z.string().max(WIRE_BOUNDS.reason).refine((value) => value.trim() !== "", { message: "reason must not be blank" }).optional() }).strict().refine((finding) => !REASON_REQUIRED_STATUSES.has(finding.status) || finding.reason !== void 0, { path: ["reason"], message: "reason is required when the status is 失败 or 未执行" });
var librariesSchema = z.array(libraryFindingSchema).min(1).max(WIRE_BOUNDS.libraries).superRefine((libraries, context) => {
  const seen = new Set();
  for (const [index, finding] of libraries.entries()) {
    if (seen.has(finding.library)) {
      context.addIssue({ code: "custom", path: [index, "library"], message: `library ${finding.library} is reported more than once` });
    }
    seen.add(finding.library);
  }
});
var topicSchema = z.string().min(1).max(WIRE_BOUNDS.topic);
var conclusionSchema = z.string().min(1).max(WIRE_BOUNDS.conclusion);
var limitationsSchema = z.array(z.string().max(WIRE_BOUNDS.limitationChars)).max(WIRE_BOUNDS.limitationItems);
var reportFields = { topic: topicSchema, libraries: librariesSchema, conclusion: conclusionSchema, limitations: limitationsSchema };
var reportSchema = z.object(reportFields).strict();
var resultMetaSchema = z.object({ tool: z.literal(TAOLU_RESEARCH_REPORT_TOOL_NAME), metaVersion: z.literal(TAOLU_RESEARCH_REPORT_META_VERSION), ...reportFields }).strict();
export { reportSchema };
