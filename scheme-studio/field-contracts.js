export const FIELD_CONTRACTS = {
  "14DAY/14天文献计量学1档2.8w": {
    "fields": {
      "研究对象": {
        "meaning": "研究对象",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[英文检索式]": {
        "meaning": "文献计量学英文布尔检索式",
        "authority": "用户检索策略；AI 只能起草，须人工核对",
        "hint": "填写完整英文检索式（含 AND / OR 与括号）；不是文献编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed"
      }
    }
  },
  "14DAY/14天文献计量学2档4.8w": {
    "fields": {
      "研究对象": {
        "meaning": "研究对象",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[英文检索词]": {
        "meaning": "文献计量学英文布尔检索式",
        "authority": "用户检索策略；AI 只能起草，须人工核对",
        "hint": "填写完整英文检索式（含 AND / OR 与括号）；不是文献编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed"
      }
    }
  },
  "14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      }
    }
  },
  "14DAY/202507-3+网络药理学+分子对接": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物_英文": {
        "meaning": "网络药理分析中与药物配对的英文名",
        "authority": "用户手动核对的药物英文名称",
        "hint": "手动核对并填写与“药物”配对的英文名；不得填写疾病/表型英文或 FAERS 检索字段。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "药物英文名"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      }
    }
  },
  "14DAY/202507-5+非肿瘤-网络药理学+WGCNA+机器学习": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物_英文": {
        "meaning": "网络药理分析中与药物配对的英文名",
        "authority": "用户手动核对的药物英文名称",
        "hint": "手动核对并填写与“药物”配对的英文名；不得填写疾病/表型英文或 FAERS 检索字段。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "药物英文名"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      }
    }
  },
  "14DAY/20250711-5+-肿瘤-WGCNA-网络毒理学": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "毒物": {
        "meaning": "毒物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[毒物英文名]": {
        "meaning": "毒物的规范英文名称",
        "authority": "对应「毒物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「毒物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "毒物英文名"
      },
      "[TCGA-疾病]": {
        "meaning": "TCGA 疾病项目/队列标识",
        "authority": "用户核对的 TCGA 原始项目/队列记录",
        "hint": "从 TCGA 原始记录复制项目/队列标识；不由模型生成编号。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 项目/队列"
      }
    }
  },
  "14DAY/20250711-5+非肿瘤网络毒理学+WGCNA+机器学习": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "毒物": {
        "meaning": "毒物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[毒物英文名]": {
        "meaning": "毒物的规范英文名称",
        "authority": "对应「毒物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「毒物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "毒物英文名"
      }
    }
  },
  "14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY": {
    "fields": {
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[药物英文名]": {
        "meaning": "药物英文名",
        "label": "药物英文名",
        "authority": "用户核对的药品说明书或原始药品记录",
        "hint": "手动填写经核对的药物英文名，不得与商品名、通用名或药物英文名互相代填。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed"
      },
      "[商品名]": {
        "meaning": "商品名",
        "label": "商品名",
        "authority": "用户核对的药品说明书或原始药品记录",
        "hint": "手动填写经核对的商品名，不得与商品名、通用名或药物英文名互相代填。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed"
      },
      "[通用名]": {
        "meaning": "通用名",
        "label": "通用名",
        "authority": "用户核对的药品说明书或原始药品记录",
        "hint": "手动填写经核对的通用名，不得与商品名、通用名或药物英文名互相代填。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed"
      }
    }
  },
  "14DAY/3+套路转录组机器学习-肿瘤-Gene signature+机器学习+免疫分析 -8.21直播间14DAY": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      }
    }
  },
  "14DAY/3+套路转录组机器学习-非肿瘤-Gene signature+机器学习+免疫分析-8.21直播间14DAY": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      }
    }
  },
  "14DAY/3+肿瘤转录组+AlphaFold 3方案-14DAY": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "14DAY/3+非肿瘤-转录组+AlphaFold 3方案-14DAY": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "14DAY/5+双疾病网毒、网药+分子对接+AlphaFold 3方案-14DAY": {
    "fields": {
      "代谢性疾病": {
        "meaning": "双疾病项目总称（标题及总述）",
        "authority": "用户确认的研究需求",
        "hint": "填写双疾病组合的项目总称；下方疾病 1、疾病 2 分别填写，彼此不自动代填。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "双疾病项目总称"
      },
      "疾病1": {
        "meaning": "第 1 个疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "疾病2": {
        "meaning": "第 2 个疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "毒物": {
        "meaning": "毒物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病1的规范英文名称",
        "authority": "对应「疾病1」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病1」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病 1 英文名"
      },
      "[疾病2英文名]": {
        "meaning": "疾病2的规范英文名称",
        "authority": "对应「疾病2」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病2」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病 2 英文名"
      },
      "[毒物英文名]": {
        "meaning": "毒物的规范英文名称",
        "authority": "对应「毒物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「毒物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "毒物英文名"
      }
    }
  },
  "MIMIC/4+MIMIC回顾性研究": {
    "fields": {
      "暴露因素1": {
        "meaning": "暴露因素1",
        "authority": "用户选择的暴露标准件库，或用户确认的指标",
        "hint": "选择不同的暴露标准件；不选择时保留待审槽段。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "暴露因素2": {
        "meaning": "暴露因素2",
        "authority": "用户选择的暴露标准件库，或用户确认的指标",
        "hint": "选择不同的暴露标准件；不选择时保留待审槽段。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      }
    }
  },
  "单细胞/4+单细胞标靶通讯": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的单细胞数据集原始记录（正文未限定数据库）",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "单细胞数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/肿瘤/2+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/肿瘤/3+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/肿瘤/4+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/肿瘤/5+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/非肿瘤/2+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/非肿瘤/3+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/非肿瘤/4+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/非肿瘤/4+单细胞通讯+拟时序方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的单细胞数据集原始记录（正文未限定数据库）",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "单细胞数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "单细胞/非肿瘤/5+单细胞方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "多组学/4+多组学+AI虚拟筛选": {
    "fields": {
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的单细胞数据集原始记录（正文未限定数据库）",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "多组学/4+多组学+AI预测靶点": {
    "fields": {
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的单细胞数据集原始记录（正文未限定数据库）",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "多组学/5+多组学虚拟敲除靶点药物发现": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "孟德尔+转录组/6+ 转录组MR": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "MR 相关编号，数据库及实体未确认",
        "authority": "未知，正文仅标 MR id",
        "hint": "此处不是 GEO 数据集；来源待确认，禁止模型猜测。",
        "aiDraft": false,
        "survey": false,
        "status": "unknown",
        "label": "MR 相关编号（来源待确认）"
      },
      "[转录组数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      },
      "[某一组织]": {
        "meaning": "GTEx eQTL 组织（全血以外的组织）",
        "authority": "用户核对的 GTEx 组织与 eQTL 数据记录",
        "hint": "填写 GTEx 中实际有对应 eQTL 数据的组织；不是 GEO 样本组织。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GTEx eQTL 组织"
      }
    }
  },
  "孟德尔+转录组/7+ 转录组MR": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      },
      "[MR结局数据集]": {
        "meaning": "MR 的两个不同结局数据集",
        "label": "MR结局数据集（两个）",
        "authority": "EBI GWAS Catalog、UK Biobank、FinnGen R12 本地原表快照；服务端逐键解析",
        "hint": "从目录选择两个不同结局 ID；同一 ID 的性别分层不能凑数。编号和表型原文保真，人种默认与原表区分。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed"
      },
      "[转录组数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 转录组数据集"
      },
      "[GTEx组织]": {
        "meaning": "GTEx eQTL 组织多选",
        "label": "GTEx组织（多选）",
        "authority": "用户原始工作簿 GTEx-Tissue 的 48 项中英文组织目录",
        "hint": "全血固定保留一次，至少再选择一种组织；不由 AI 起草，不裁定 GTEx 10+ 规则。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed"
      }
    }
  },
  "孟德尔+转录组/8+ 双疾病转录组MR-4": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[id]": {
        "meaning": "未确认类型的 MR 相关编号（不是已证实的文献编号）",
        "authority": "未知，模板未给出完整数据库与实体归属",
        "hint": "来源及暴露/结局归属待确认；不得自动编造。",
        "aiDraft": false,
        "survey": false,
        "status": "unknown",
        "label": "MR 相关编号（来源待确认）"
      },
      "[pmid]": {
        "meaning": "参考文献的 PubMed PMID；重复出现点的文献归属未确认",
        "authority": "PubMed 文献记录（模板明确写出参考文献 PMID）；本次未核查具体记录",
        "hint": "从原文对应 PubMed 记录复制，不转换数字，不让模型猜测。",
        "aiDraft": false,
        "survey": false,
        "status": "partial",
        "label": "参考文献 PMID（归属待确认）"
      }
    }
  },
  "孟德尔+转录组/8+ 转录组MR": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[id]": {
        "meaning": "未确认类型的 MR 相关编号（不是已证实的文献编号）",
        "authority": "未知，模板未给出完整数据库与实体归属",
        "hint": "来源及暴露/结局归属待确认；不得自动编造。",
        "aiDraft": false,
        "survey": false,
        "status": "unknown",
        "label": "MR 相关编号（来源待确认）"
      },
      "[TCGA-疾病]": {
        "meaning": "TCGA 疾病项目/队列标识",
        "authority": "用户核对的 TCGA 原始项目/队列记录",
        "hint": "从 TCGA 原始记录复制项目/队列标识；不由模型生成编号。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 项目/队列"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      },
      "[组织]": {
        "meaning": "GTEx eQTL 组织（全血以外的组织）",
        "authority": "用户核对的 GTEx 组织与 eQTL 数据记录",
        "hint": "填写 GTEx 中实际有对应 eQTL 数据的组织；不是 GEO 样本组织。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GTEx eQTL 组织"
      }
    }
  },
  "孟德尔+转录组/8+ 转录组单细胞MR": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[转录组数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[id]": {
        "meaning": "未确认类型的 MR 相关编号（不是已证实的文献编号）",
        "authority": "未知，模板未给出完整数据库与实体归属",
        "hint": "来源及暴露/结局归属待确认；不得自动编造。",
        "aiDraft": false,
        "survey": false,
        "status": "unknown",
        "label": "MR 相关编号（来源待确认）"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "孟德尔+转录组/9+转录组单细胞MR": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "MR 相关编号，数据库及实体未确认",
        "authority": "未知，正文仅标 MR id",
        "hint": "此处不是 GEO 数据集；来源待确认，禁止模型猜测。",
        "aiDraft": false,
        "survey": false,
        "status": "unknown",
        "label": "MR 相关编号（来源待确认）"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[转录组数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      },
      "[某一组织]": {
        "meaning": "GTEx eQTL 组织（全血以外的组织）",
        "authority": "用户核对的 GTEx 组织与 eQTL 数据记录",
        "hint": "填写 GTEx 中实际有对应 eQTL 数据的组织；不是 GEO 样本组织。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GTEx eQTL 组织"
      }
    }
  },
  "网络药理学/2+网药方案-中药": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "中药": {
        "meaning": "中药",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[中药英文名]": {
        "meaning": "中药的规范英文名称",
        "authority": "对应「中药」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「中药」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "中药英文名"
      }
    }
  },
  "网络药理学/2+网药方案-化合物": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[药物英文名]": {
        "meaning": "药物的规范英文名称",
        "authority": "对应「药物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「药物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "药物英文名"
      }
    }
  },
  "网络药理学/3+网药方案-中药": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "中药": {
        "meaning": "中药",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[中药英文名]": {
        "meaning": "中药的规范英文名称",
        "authority": "对应「中药」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「中药」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "中药英文名"
      }
    }
  },
  "网络药理学/3+网药方案-化合物": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[药物英文名]": {
        "meaning": "药物的规范英文名称",
        "authority": "对应「药物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「药物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "药物英文名"
      }
    }
  },
  "网络药理学/4+网药方案-中药 ": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "中药": {
        "meaning": "中药",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[中药英文名]": {
        "meaning": "中药的规范英文名称",
        "authority": "对应「中药」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「中药」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "中药英文名"
      }
    }
  },
  "网络药理学/4+网药方案-化合物 ": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "药物": {
        "meaning": "药物",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[药物英文名]": {
        "meaning": "药物的规范英文名称",
        "authority": "对应「药物」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「药物」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "药物英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 2+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 3+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 4+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 5+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 6+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 7+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤 8+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/肿瘤/肿瘤10+方案": {
    "fields": {
      "肿瘤": {
        "meaning": "肿瘤",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "TCGA 疾病队列数据",
        "authority": "用户核对的 TCGA 队列记录",
        "hint": "填写 TCGA 原始队列标识及必要说明；此处不是 GEO 编号，不走 GEO 调研。",
        "aiDraft": false,
        "survey": false,
        "status": "confirmed",
        "label": "TCGA 数据集"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[肿瘤英文名]": {
        "meaning": "肿瘤的规范英文名称",
        "authority": "对应「肿瘤」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「肿瘤」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "肿瘤英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/3+双疾病方案": {
    "fields": {
      "疾病1": {
        "meaning": "第 1 个疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "疾病2": {
        "meaning": "第 2 个疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病1训练集1]": {
        "meaning": "疾病1的训练转录组数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病1验证集1]": {
        "meaning": "疾病1的验证转录组数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病2训练集1]": {
        "meaning": "疾病2的训练转录组数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病2验证集1]": {
        "meaning": "疾病2的验证转录组数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病1的规范英文名称",
        "authority": "对应「疾病1」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病1」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病 1 英文名"
      },
      "[疾病2英文名]": {
        "meaning": "疾病2的规范英文名称",
        "authority": "对应「疾病2」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病2」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病 2 英文名"
      }
    }
  },
  "转录组/非肿瘤/6+三重虚拟筛选": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[训练集 1个]": {
        "meaning": "转录组训练数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[验证集 1个]": {
        "meaning": "转录组验证数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[单细胞数据集]": {
        "meaning": "单细胞表达数据集",
        "authority": "用户核对的单细胞数据集原始记录（正文未限定数据库）",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/非肿瘤2+方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/非肿瘤3+方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/非肿瘤4+方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/非肿瘤5+方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  },
  "转录组/非肿瘤/非肿瘤6+方案": {
    "fields": {
      "疾病": {
        "meaning": "疾病",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "表型": {
        "meaning": "表型",
        "authority": "用户确认的研究需求",
        "hint": "按已确认的研究需求填写；生成时不改写输入。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed"
      },
      "[数据集]": {
        "meaning": "GEO 表达数据集",
        "authority": "用户核对的 GEO 数据集记录；调研结果须核对后选择",
        "hint": "逐条填写完整数据集信息：编号（物种，组织，分组描述，测序类型）；保留原始编号。",
        "aiDraft": false,
        "survey": true,
        "status": "confirmed",
        "label": "GEO 数据集"
      },
      "[疾病英文名]": {
        "meaning": "疾病的规范英文名称",
        "authority": "对应「疾病」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「疾病」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "疾病英文名"
      },
      "[表型英文名]": {
        "meaning": "表型的规范英文名称",
        "authority": "对应「表型」的用户输入及经人工核对的规范英文术语；AI 仅起草",
        "hint": "仅对应「表型」，可手填；AI 草稿须核对，不用于生成数据库编号。",
        "aiDraft": true,
        "survey": true,
        "status": "confirmed",
        "label": "表型英文名"
      }
    }
  }
};
