const present = value => value !== undefined && value !== null && String(value).trim() !== '';

export function registeredFlag(value) {
  if (value === true || value === false) return value;
  const text = String(value ?? '').trim();
  if (/^(?:是|有|true|yes)(?:$|[，,、：:；;\s])/i.test(text)) return true;
  if (/^(?:否|无|false|no)(?:$|[，,、：:；;\s])/i.test(text)) return false;
  return null;
}

const negativeCondition = /(?:不(?:需要|要求|限定|限制)|无需|不必|无需具备)\s*(?:有|含|包含|带有|具备)?\s*(?:临床|预后|生存|随访)(?:信息|资料|数据)?(?:要求)?|(?:临床|预后|生存|随访)(?:信息|资料|数据)?\s*(?:不要求|不需要|不限|无要求|无须|无需)/gi;
const condition = /(?:有|含|包含|需要|要求|带有|具备)?\s*(?:临床|预后|生存|随访)(?:信息|资料|数据)?/gi;
export function stripSurveyConditions(text) {
  return String(text || '').replace(negativeCondition, ' ').replace(condition, ' ');
}

export function surveyConstraints(values = {}, needText = '') {
  const text = String(needText || '').replace(negativeCondition, ' ');
  const field = pattern => Object.entries(values).find(([key, value]) => pattern.test(key) && present(value))?.[1];
  const clinical = field(/临床|hasClinical/i);
  const prognosis = field(/预后|生存|随访|hasPrognosis/i);
  const tissueField = field(/组织|tissue/i);
  const tissueText = /(?:组织|tissue)\s*[:：]\s*([^,，;；\n]+)/i.exec(text)?.[1] || text.split(/[,，;；、\n]/).slice(1).map(s => s.trim()).find(s => /^(?:肺|血|全血|血浆|血清|肝|肾|脑|肠|心脏|肿瘤组织|肺组织|肝组织|肾组织)$/i.test(s));
  return {
    hasClinical: registeredFlag(clinical) === true || /(?:有|含|包含|需要|要求|带有|具备).{0,5}临床|临床(?:信息|资料|数据)|临床\s*[:：]\s*(?:是|有|true|yes)/i.test(text),
    hasPrognosis: registeredFlag(prognosis) === true || /(?:有|含|包含|需要|要求|带有|具备).{0,5}(?:预后|生存|随访)|(?:预后|生存|随访)(?:信息|资料|数据)|(?:预后|生存|随访)\s*[:：]\s*(?:是|有|true|yes)/i.test(text),
    tissue: String(tissueField || tissueText || '').trim(),
  };
}

export function matchesSurveyConstraints(record, constraints = {}) {
  const clinical = registeredFlag(record?.hasClinical ?? record?.clinical);
  const prognosis = registeredFlag(record?.hasPrognosis ?? record?.prognosis);
  if (constraints.hasClinical && clinical !== true) return false;
  if (constraints.hasPrognosis && prognosis !== true) return false;
  if (constraints.tissue && !String(record?.tissue || '').toLowerCase().includes(String(constraints.tissue).toLowerCase())) return false;
  return true;
}
