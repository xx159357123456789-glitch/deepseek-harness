/**
 * The fund-path rules, compiled from `D:\claude\yunying\config\fund_rules.yaml`.
 *
 * The upstream `fund_path` reads that YAML at runtime. That loader is not
 * ported: the data becomes this compiled module, so the package keeps no YAML
 * dependency and performs no runtime file read.
 *
 * Source of record: `D:\claude\yunying\config\fund_rules.yaml` (国自然/省自然
 * 公开申报条件的简化版). The upstream header notes the form collects neither
 * age nor professional title, so the rules only propose a path and the
 * report must echo each category's `conditions` verbatim for the operator and
 * customer to confirm. Every value below is copied verbatim from the source
 * file; upstream YAML edits require recompiling this module.
 *
 * @module
 */

import type { FundCategory, FundCategoryId } from './types.ts'

/**
 * Every fund category, keyed by id (the upstream `by_id` dict).
 *
 * `diqu` is declared but no path references it; it stays because the
 * upstream lookup admits any path entry naming it.
 */
export const FUND_CATEGORIES: Readonly<Record<FundCategoryId, FundCategory>> = {
  qingnian: {
    id: 'qingnian',
    name: '国家自然科学基金青年科学基金项目',
    level: '国家级',
    fit_text: '科研起步阶段的首次国家级项目，是后续面上的敲门砖',
    conditions: [
      '男性申请人当年1月1日未满35周岁，女性未满38周岁（以官方当年通告为准）',
      '具有博士学位，或中级及以上职称',
      '未主持过国家级项目',
    ],
    suggest_when: ['临床医生', '在校老师', '博士在读', '其他'],
  },
  mianshang: {
    id: 'mianshang',
    name: '国家自然科学基金面上项目',
    level: '国家级',
    fit_text: '有前期研究积累（已发表相关SCI/已结题青年基金）后的主力项目',
    conditions: [
      '具有高级专业技术职务（职称），或具有博士学位',
      '有与申请方向相关的研究基础',
    ],
    suggest_when: ['临床医生', '在校老师', '其他'],
  },
  diqu: {
    id: 'diqu',
    name: '国家自然科学基金地区科学基金项目',
    level: '国家级',
    fit_text: '特定省份/地区单位科研人员，竞争强度低于面上',
    conditions: [
      '依托单位属于地区基金覆盖范围（以官方名单为准）',
      '条件同面上项目',
    ],
    suggest_when: ['临床医生', '在校老师', '其他'],
  },
  sheng: {
    id: 'sheng',
    name: '省自然科学基金/省部级课题',
    level: '省部级',
    fit_text: '国家级项目的练兵场与前期基础积累途径，申报窗口各省不同',
    conditions: [
      '条件各省不同，一般门槛低于国家级',
    ],
    suggest_when: ['临床医生', '在校老师', '硕士在读', '博士在读', '其他'],
  },
  xiaoyuan: {
    id: 'xiaoyuan',
    name: '院校级课题/校基金',
    level: '院校级',
    fit_text: '在读学生与新入职人员的第一个课题，用于积累前期基础',
    conditions: [
      '本院校在读/在职，具体以院校通知为准',
    ],
    suggest_when: ['硕士在读', '博士在读'],
  },
}

/**
 * The `其他` path — also the fallback for any role without a {@link FUND_PATHS}
 * entry: the upstream lookup is `rules["paths"].get(profile.role,
 * rules["paths"]["其他"])`.
 */
export const FUND_PATH_FALLBACK: readonly FundCategoryId[] = ['sheng', 'qingnian', 'mianshang']

/**
 * Fund-path category ids keyed by role, in the source file's declaration
 * order. Every id names a {@link FUND_CATEGORIES} entry — the compiled-data
 * invariant the upstream lookup's `if category_id in by_id` guard protects
 * against YAML drift, and which `tests/matcher.spec.ts` asserts for this
 * module. The source declares the same list for `临床医生`, `在校老师`, and
 * `其他`, so those keys share {@link FUND_PATH_FALLBACK}.
 */
export const FUND_PATHS: Readonly<Record<string, readonly FundCategoryId[]>> = {
  '硕士在读': ['xiaoyuan', 'sheng'],
  '博士在读': ['xiaoyuan', 'sheng', 'qingnian'],
  '临床医生': FUND_PATH_FALLBACK,
  '在校老师': FUND_PATH_FALLBACK,
  '其他': FUND_PATH_FALLBACK,
}
