/**
 * The disease taxonomy this package ships: each family maps a canonical disease
 * name to its alias, related, and excluded term sets.
 *
 * Every literal is transcribed name for name from the source module this package
 * ports, so spelling, list order, and repeated entries are preserved. Repetition is
 * deliberate: `"rheumatoid arthritis"` appears twice among the rheumatoid-arthritis
 * aliases in the source, and a consumer diffing this table against that source should
 * see no difference it did not introduce.
 * @module @deepseek-ai/dsh-taolu-disease-taxonomy/families
 */

import type { DiseaseRelations } from './types.ts'

/** The canonical disease name to its alias, related, and excluded terms. */
export type DiseaseFamily = Readonly<Record<string, DiseaseRelations>>

/** Every family of {@link DISEASE_FAMILIES}, keyed by family name. */
export type DiseaseFamilies = Readonly<Record<string, DiseaseFamily>>

/** Disease families keyed by family name, then by canonical disease name. */
export const DISEASE_FAMILIES = {
  '关节炎': {
    '类风湿关节炎': {
      aliases: [
        '类风湿关节炎', '类风湿性关节炎', 'rheumatoid arthritis', 'RA', '类风关', 'rheumatoid arthritis',
      ],
      related_but_different: [
        '幼年特发性关节炎', 'JIA', 'sJIA', '成人斯蒂尔病', "Adult-onset Still's disease",
      ],
      excludes: [
        '骨关节炎', 'OA', 'osteoarthritis', '银屑病关节炎', 'PsA', 'psoriatic arthritis', '痛风性关节炎', 'gouty arthritis', '强直性脊柱炎', 'AS', 'ankylosing spondylitis', '反应性关节炎', 'reactive arthritis', '感染性关节炎', 'septic arthritis',
      ],
    },
    '骨关节炎': {
      aliases: [
        '骨关节炎', '骨关节病', '退行性骨关节病', 'osteoarthritis', 'OA', 'degenerative joint disease', '骨性关节炎',
      ],
      related_but_different: [
        '类风湿关节炎', 'RA',
      ],
      excludes: [
        '类风湿关节炎', 'RA', 'rheumatoid arthritis', '痛风', 'gout',
      ],
    },
    '痛风性关节炎': {
      aliases: [
        '痛风性关节炎', '痛风', 'gout', 'gouty arthritis', '高尿酸血症性关节炎',
      ],
      related_but_different: [
        '假性痛风', 'pseudogout', 'CPPD',
      ],
      excludes: [
        '类风湿关节炎', 'RA', '骨关节炎', 'OA',
      ],
    },
    '强直性脊柱炎': {
      aliases: [
        '强直性脊柱炎', 'ankylosing spondylitis', 'AS', '脊柱关节病', 'spondyloarthropathy',
      ],
      related_but_different: [
        '银屑病关节炎', 'PsA', '反应性关节炎', 'reactive arthritis', '炎症性肠病相关性关节炎',
      ],
      excludes: [
        '类风湿关节炎', 'RA', '骨关节炎', 'OA',
      ],
    },
    '银屑病关节炎': {
      aliases: [
        '银屑病关节炎', 'psoriatic arthritis', 'PsA', '牛皮癣关节炎', '关节型银屑病',
      ],
      related_but_different: [
        '强直性脊柱炎', 'AS', '类风湿关节炎', 'RA',
      ],
      excludes: [
        '骨关节炎', 'OA', '痛风', 'gout',
      ],
    },
  },
  '肺癌': {
    '非小细胞肺癌': {
      aliases: [
        '非小细胞肺癌', 'non-small cell lung cancer', 'NSCLC', '非小细胞肺癌NSCLC',
      ],
      related_but_different: [
        '肺腺癌', 'LUAD', 'lung adenocarcinoma', '肺鳞癌', 'SCC', 'squamous cell carcinoma of lung', '大细胞肺癌', 'large cell lung cancer',
      ],
      excludes: [
        '小细胞肺癌', 'SCLC', 'small cell lung cancer', '燕麦细胞癌', 'oat cell carcinoma',
      ],
    },
    '肺腺癌': {
      aliases: [
        '肺腺癌', 'lung adenocarcinoma', 'LUAD', 'LADC', 'pulmonary adenocarcinoma', '支气管肺泡癌', 'bronchioloalveolar carcinoma', 'BAC',
      ],
      related_but_different: [
        '非小细胞肺癌', 'NSCLC', '浸润性肺腺癌', 'invasive lung adenocarcinoma', '原位腺癌', 'AIS', '微浸润腺癌', 'MIA',
      ],
      excludes: [
        '小细胞肺癌', 'SCLC', '肺鳞癌', 'squamous cell carcinoma', '大细胞肺癌',
      ],
    },
    '肺鳞癌': {
      aliases: [
        '肺鳞癌', '肺鳞状细胞癌', 'squamous cell carcinoma of lung', 'lung SCC', 'SCC', '肺表皮样癌',
      ],
      related_but_different: [
        '非小细胞肺癌', 'NSCLC',
      ],
      excludes: [
        '肺腺癌', 'LUAD', '小细胞肺癌', 'SCLC',
      ],
    },
    '小细胞肺癌': {
      aliases: [
        '小细胞肺癌', 'small cell lung cancer', 'SCLC', '肺小细胞癌', '燕麦细胞癌', 'oat cell carcinoma',
      ],
      related_but_different: [
        '大细胞神经内分泌癌', 'LCNEC',
      ],
      excludes: [
        '非小细胞肺癌', 'NSCLC', 'non-small cell lung cancer', '肺腺癌', 'LUAD', '肺鳞癌',
      ],
    },
  },
  '糖尿病': {
    '1型糖尿病': {
      aliases: [
        '1型糖尿病', '一型糖尿病', 'I型糖尿病', 'type 1 diabetes', 'type 1 diabetes mellitus', 'T1DM', 'T1D', '胰岛素依赖型糖尿病', 'IDDM', '青少年糖尿病', 'juvenile diabetes',
      ],
      related_but_different: [
        'LADA', 'latent autoimmune diabetes in adults',
      ],
      excludes: [
        '2型糖尿病', 'T2DM', 'T2D', 'type 2 diabetes', '妊娠糖尿病', 'GDM', 'gestational diabetes',
      ],
    },
    '2型糖尿病': {
      aliases: [
        '2型糖尿病', '二型糖尿病', 'II型糖尿病', 'type 2 diabetes', 'type 2 diabetes mellitus', 'T2DM', 'T2D', '非胰岛素依赖型糖尿病', 'NIDDM', '成人型糖尿病',
      ],
      related_but_different: [
        '代谢综合征', 'metabolic syndrome', '胰岛素抵抗', 'insulin resistance',
      ],
      excludes: [
        '1型糖尿病', 'T1DM', 'T1D', 'type 1 diabetes', '妊娠糖尿病', 'GDM',
      ],
    },
    '妊娠糖尿病': {
      aliases: [
        '妊娠糖尿病', '妊娠期糖尿病', 'gestational diabetes', 'gestational diabetes mellitus', 'GDM',
      ],
      related_but_different: [
        '糖尿病合并妊娠',
      ],
      excludes: [
        '1型糖尿病', 'T1DM', '2型糖尿病', 'T2DM',
      ],
    },
    '糖尿病足': {
      aliases: [
        '糖尿病足', '糖尿病足病', '糖尿病足溃疡', 'diabetic foot', 'DF', 'DFU', 'diabetic foot ulcer', '糖尿病足坏疽', 'diabetic gangrene',
      ],
      related_but_different: [
        '糖尿病周围神经病变', 'DPN', '糖尿病周围血管病变',
      ],
      excludes: [],
    },
  },
  '肝炎': {
    '乙型肝炎': {
      aliases: [
        '乙型肝炎', '乙肝', 'hepatitis B', 'HB', '慢性乙型肝炎', 'CHB', 'chronic hepatitis B', 'HBV感染', 'hepatitis B virus',
      ],
      related_but_different: [
        '丁型肝炎', 'hepatitis D', 'HDV',
      ],
      excludes: [
        '丙型肝炎', 'HCV', 'hepatitis C', '甲型肝炎', 'HAV', 'hepatitis A', '戊型肝炎', 'HEV', 'hepatitis E', '自身免疫性肝炎', 'AIH', 'autoimmune hepatitis',
      ],
    },
    '丙型肝炎': {
      aliases: [
        '丙型肝炎', '丙肝', 'hepatitis C', 'HC', '慢性丙型肝炎', 'chronic hepatitis C', 'HCV感染', 'hepatitis C virus',
      ],
      related_but_different: [],
      excludes: [
        '乙型肝炎', 'HBV', 'hepatitis B', '甲型肝炎', 'HAV', '自身免疫性肝炎', 'AIH',
      ],
    },
    '自身免疫性肝炎': {
      aliases: [
        '自身免疫性肝炎', 'autoimmune hepatitis', 'AIH', '自身免疫性肝病',
      ],
      related_but_different: [
        '原发性胆汁性胆管炎', 'PBC', '原发性硬化性胆管炎', 'PSC',
      ],
      excludes: [
        '乙型肝炎', 'HBV', '丙型肝炎', 'HCV', '酒精性肝炎', 'alcoholic hepatitis',
      ],
    },
  },
  '心脑血管': {
    '脑梗死': {
      aliases: [
        '脑梗死', '脑梗塞', '缺血性脑卒中', 'cerebral infarction', 'ischemic stroke', '脑血栓形成', 'cerebral thrombosis', '脑栓塞', 'cerebral embolism',
      ],
      related_but_different: [
        '短暂性脑缺血发作', 'TIA', 'transient ischemic attack', '腔隙性脑梗死', 'lacunar infarction',
      ],
      excludes: [
        '脑出血', 'cerebral hemorrhage', 'intracerebral hemorrhage', '蛛网膜下腔出血', 'SAH', 'subarachnoid hemorrhage',
      ],
    },
    '冠心病': {
      aliases: [
        '冠心病', '冠状动脉粥样硬化性心脏病', 'coronary heart disease', 'CHD', 'coronary artery disease', 'CAD', '心肌缺血', 'myocardial ischemia', '心绞痛', 'angina pectoris', '急性冠脉综合征', 'ACS', 'acute coronary syndrome',
      ],
      related_but_different: [
        '心肌梗死', 'MI', 'myocardial infarction', 'AMI', 'acute myocardial infarction',
      ],
      excludes: [
        '心力衰竭', 'heart failure', 'HF', '心肌病', 'cardiomyopathy', '心瓣膜病', 'valvular heart disease',
      ],
    },
    '高血压': {
      aliases: [
        '高血压', '高血压病', '原发性高血压', 'hypertension', 'essential hypertension', 'HTN',
      ],
      related_but_different: [
        '继发性高血压', 'secondary hypertension', '高血压肾病', 'hypertensive nephropathy', '高血压心脏病', 'hypertensive heart disease',
      ],
      excludes: [
        '低血压', 'hypotension', '肺动脉高压', 'pulmonary hypertension',
      ],
    },
    '心力衰竭': {
      aliases: [
        '心力衰竭', '心衰', 'heart failure', 'HF', '充血性心力衰竭', 'CHF', 'congestive heart failure', '射血分数降低的心衰', 'HFrEF', '射血分数保留的心衰', 'HFpEF',
      ],
      related_but_different: [
        '急性心力衰竭', 'acute heart failure', '慢性心力衰竭', 'chronic heart failure',
      ],
      excludes: [
        '冠心病', 'CHD', '心肌梗死', 'MI',
      ],
    },
    '心房颤动': {
      aliases: [
        '心房颤动', '房颤', 'atrial fibrillation', 'AF', 'Afib', '持续性房颤', 'persistent atrial fibrillation', '阵发性房颤', 'paroxysmal atrial fibrillation',
      ],
      related_but_different: [
        '心房扑动', 'atrial flutter', 'AFL', '室上性心动过速', 'SVT',
      ],
      excludes: [
        '室性心动过速', 'ventricular tachycardia', 'VT', '心室颤动', 'ventricular fibrillation', 'VF',
      ],
    },
  },
} satisfies DiseaseFamilies
