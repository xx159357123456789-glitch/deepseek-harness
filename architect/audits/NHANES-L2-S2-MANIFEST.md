# NHANES S2 官方文件目录核对记录

状态：M1 官方目录范围已确定为133个实际XPT/HTML配对：129个2017路径组件文件，加4个S2目录明确引用的共享参考字典。测试员v2纠正链接解析，c7d9d713消息补齐共享字典的官方说明；父会话据此接受该目录集合。该文档是普通调查记录，不是可执行导入配置，也不是数据已下载或已验收的证明；全量下载仍须通过六文件试点后另行放行。

## 来源与范围

来源为 GLM 测试员真实会话 0f49f1b0-a9a5-4d1c-8a3d-9c04efa8cb34 的 M1 修订版报告，抓取时间 2026-10-29 09:24:19–09:24:31 UTC，五页均报告 HTTP 200。v2 取代初版错误的 HTML 模板与大小写比对结果；实际链接以逐行 href 为准，不能由这里展示的规律倒推缺失地址。

- [Demographics 官方目录](https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Demographics&Cycle=2017-2018)
- [Dietary 官方目录](https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Dietary&Cycle=2017-2018)
- [Examination 官方目录](https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Examination&Cycle=2017-2018)
- [Laboratory 官方目录](https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Laboratory&Cycle=2017-2018)
- [Questionnaire 官方目录](https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Questionnaire&Cycle=2017-2018)

| 组件 | 公开 XPT / HTML 配对数 |
|---|---|
| Demographics | 1 |
| Dietary | 14 |
| Examination | 14 |
| Laboratory | 60 |
| Questionnaire | 44 |
| 合计（无跨组件重复） | 133 |

六个试点 DEMO_J、BMX_J、DIQ_J、GLU_J、COT_J、DR1IFF_J 均在目录集合内。129 组链接在 Public/2017 路径，4 组为下表明确标注的例外；路径年份不是受试者周期或文件类型的充分证据。

## 撤回与待核验项

- SSEVD_J：Laboratory 页原文为“Enterovirus D68 (EV-D68) - Serum (Surplus) … SSEVD_J Data [XPT - 124.6 KB] … Withdrawn”。官方目录无可用配对下载链接，单独记录为官方撤回，不属于当前 133 个有效配对集合；不猜测旧地址或绕过撤回下载。
- DSBI、DSII、DSPI 的实际地址位于 Public/1999，官方说明对应补充剂配方/成分/产品信息（目录记录2025-02发布）；RXQ_DRUG位于Public/1988，说明为跨周期药品信息（2007-08首发、2021-09修订）。四份说明均无SEQN，字段为产品/成分/药品ID，按S2官方目录依赖纳入，独立标记reference，不称为2017受试者表。候选关联字段为DSDBID、DSDPID/DSDIID、DSDPID、RXDDRGID；是否构成唯一键必须在真实数据中核验，不把说明推定变成未测试的唯一性约束。保留其实际覆盖期、发布版本与来源。
- 本次未下载 XPT，未做逐链接 HEAD 或字节数实测；HTTP 目录成功不等于所有文件均可下载。发布/修订文本应在后续保存原始目录行，不能把未解析出日期当官方未提供。

## 候选集合摘要

逐条使用 component|filecode|绝对XPT地址|绝对HTML地址，按 ASCII 字典序排列，每条以 LF 结束，UTF-8 编码。仅计算链接集合，不含拟定类别或发布时间。SHA-256：

`80466a2f6bc49ed1982c259846071e83ccdafdb6825c120b2fc4fb77ff3e0385`

此摘要固定本次已确定的133个链接组，用于比对后续机器清单，不替代XPT文件本身的SHA-256。四个共享参考字典已经确认纳入S2目录依赖；发生增删或实际链接变更时必须报告，不静默改变该集合。

## 完整实际配对清单

| 组件 | 代码 | 数据 | 说明 | 当前说明 |
|---|---|---|---|---|
| Demographics | DEMO_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEMO_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEMO_J.htm>) | 2017 路径组件文件 |
| Dietary | DR1IFF_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR1IFF_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR1IFF_J.htm>) | 2017 路径组件文件 |
| Dietary | DR1TOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR1TOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR1TOT_J.htm>) | 2017 路径组件文件 |
| Dietary | DR2IFF_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR2IFF_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR2IFF_J.htm>) | 2017 路径组件文件 |
| Dietary | DR2TOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR2TOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DR2TOT_J.htm>) | 2017 路径组件文件 |
| Dietary | DRXFCD_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DRXFCD_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DRXFCD_J.htm>) | 2017 路径组件文件 |
| Dietary | DS1IDS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS1IDS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS1IDS_J.htm>) | 2017 路径组件文件 |
| Dietary | DS1TOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS1TOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS1TOT_J.htm>) | 2017 路径组件文件 |
| Dietary | DS2IDS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS2IDS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS2IDS_J.htm>) | 2017 路径组件文件 |
| Dietary | DS2TOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS2TOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DS2TOT_J.htm>) | 2017 路径组件文件 |
| Dietary | DSBI | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSBI.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSBI.htm>) | S2共享参考字典；实际路径 1999 |
| Dietary | DSII | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSII.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSII.htm>) | S2共享参考字典；实际路径 1999 |
| Dietary | DSPI | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSPI.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1999/DataFiles/DSPI.htm>) | S2共享参考字典；实际路径 1999 |
| Dietary | DSQIDS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DSQIDS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DSQIDS_J.htm>) | 2017 路径组件文件 |
| Dietary | DSQTOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DSQTOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DSQTOT_J.htm>) | 2017 路径组件文件 |
| Examination | AUX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUX_J.htm>) | 2017 路径组件文件 |
| Examination | AUXAR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXAR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXAR_J.htm>) | 2017 路径组件文件 |
| Examination | AUXTYM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXTYM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXTYM_J.htm>) | 2017 路径组件文件 |
| Examination | AUXWBR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXWBR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUXWBR_J.htm>) | 2017 路径组件文件 |
| Examination | BMX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BMX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BMX_J.htm>) | 2017 路径组件文件 |
| Examination | BPX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPX_J.htm>) | 2017 路径组件文件 |
| Examination | BPXO_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPXO_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPXO_J.htm>) | 2017 路径组件文件 |
| Examination | DXX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXX_J.htm>) | 2017 路径组件文件 |
| Examination | DXXAG_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXAG_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXAG_J.htm>) | 2017 路径组件文件 |
| Examination | DXXFEM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXFEM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXFEM_J.htm>) | 2017 路径组件文件 |
| Examination | DXXSPN_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXSPN_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DXXSPN_J.htm>) | 2017 路径组件文件 |
| Examination | LUX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/LUX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/LUX_J.htm>) | 2017 路径组件文件 |
| Examination | OHXDEN_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHXDEN_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHXDEN_J.htm>) | 2017 路径组件文件 |
| Examination | OHXREF_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHXREF_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHXREF_J.htm>) | 2017 路径组件文件 |
| Laboratory | ALB_CR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ALB_CR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ALB_CR_J.htm>) | 2017 路径组件文件 |
| Laboratory | BIOPRO_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BIOPRO_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BIOPRO_J.htm>) | 2017 路径组件文件 |
| Laboratory | CBC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBC_J.htm>) | 2017 路径组件文件 |
| Laboratory | CMV_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CMV_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CMV_J.htm>) | 2017 路径组件文件 |
| Laboratory | COT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/COT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/COT_J.htm>) | 2017 路径组件文件 |
| Laboratory | CRCO_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CRCO_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CRCO_J.htm>) | 2017 路径组件文件 |
| Laboratory | DEET_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEET_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEET_J.htm>) | 2017 路径组件文件 |
| Laboratory | EPHPP_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/EPHPP_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/EPHPP_J.htm>) | 2017 路径组件文件 |
| Laboratory | ETHOX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ETHOX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ETHOX_J.htm>) | 2017 路径组件文件 |
| Laboratory | FASTQX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FASTQX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FASTQX_J.htm>) | 2017 路径组件文件 |
| Laboratory | FERTIN_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FERTIN_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FERTIN_J.htm>) | 2017 路径组件文件 |
| Laboratory | FETIB_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FETIB_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FETIB_J.htm>) | 2017 路径组件文件 |
| Laboratory | FOLATE_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FOLATE_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FOLATE_J.htm>) | 2017 路径组件文件 |
| Laboratory | FOLFMS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FOLFMS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FOLFMS_J.htm>) | 2017 路径组件文件 |
| Laboratory | FR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FR_J.htm>) | 2017 路径组件文件 |
| Laboratory | GHB_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/GHB_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/GHB_J.htm>) | 2017 路径组件文件 |
| Laboratory | GLU_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/GLU_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/GLU_J.htm>) | 2017 路径组件文件 |
| Laboratory | HDL_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HDL_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HDL_J.htm>) | 2017 路径组件文件 |
| Laboratory | HEPA_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPA_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPA_J.htm>) | 2017 路径组件文件 |
| Laboratory | HEPB_S_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPB_S_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPB_S_J.htm>) | 2017 路径组件文件 |
| Laboratory | HEPBD_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPBD_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPBD_J.htm>) | 2017 路径组件文件 |
| Laboratory | HEPC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPC_J.htm>) | 2017 路径组件文件 |
| Laboratory | HEPE_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPE_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEPE_J.htm>) | 2017 路径组件文件 |
| Laboratory | HIV_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HIV_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HIV_J.htm>) | 2017 路径组件文件 |
| Laboratory | HSCRP_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HSCRP_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HSCRP_J.htm>) | 2017 路径组件文件 |
| Laboratory | IHGEM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/IHGEM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/IHGEM_J.htm>) | 2017 路径组件文件 |
| Laboratory | INS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/INS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/INS_J.htm>) | 2017 路径组件文件 |
| Laboratory | OPD_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OPD_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OPD_J.htm>) | 2017 路径组件文件 |
| Laboratory | PAH_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAH_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAH_J.htm>) | 2017 路径组件文件 |
| Laboratory | PBCD_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PBCD_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PBCD_J.htm>) | 2017 路径组件文件 |
| Laboratory | PERNT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PERNT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PERNT_J.htm>) | 2017 路径组件文件 |
| Laboratory | PFAS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PFAS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PFAS_J.htm>) | 2017 路径组件文件 |
| Laboratory | PHTHTE_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PHTHTE_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PHTHTE_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSAGP_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSAGP_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSAGP_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSFR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSFR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSFR_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSGLYP_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSGLYP_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSGLYP_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSNEON_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSNEON_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSNEON_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSPFAS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSPFAS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSPFAS_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSTST_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSTST_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSTST_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSUVCM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSUVCM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSUVCM_J.htm>) | 2017 路径组件文件 |
| Laboratory | SSUVOC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSUVOC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SSUVOC_J.htm>) | 2017 路径组件文件 |
| Laboratory | TCHOL_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TCHOL_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TCHOL_J.htm>) | 2017 路径组件文件 |
| Laboratory | TFR_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TFR_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TFR_J.htm>) | 2017 路径组件文件 |
| Laboratory | TRIGLY_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TRIGLY_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/TRIGLY_J.htm>) | 2017 路径组件文件 |
| Laboratory | UAS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UAS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UAS_J.htm>) | 2017 路径组件文件 |
| Laboratory | UCFLOW_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCFLOW_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCFLOW_J.htm>) | 2017 路径组件文件 |
| Laboratory | UCM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCM_J.htm>) | 2017 路径组件文件 |
| Laboratory | UCOT_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCOT_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCOT_J.htm>) | 2017 路径组件文件 |
| Laboratory | UCPREG_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCPREG_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UCPREG_J.htm>) | 2017 路径组件文件 |
| Laboratory | UHG_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UHG_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UHG_J.htm>) | 2017 路径组件文件 |
| Laboratory | UIO_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UIO_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UIO_J.htm>) | 2017 路径组件文件 |
| Laboratory | UM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UM_J.htm>) | 2017 路径组件文件 |
| Laboratory | UNI_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UNI_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UNI_J.htm>) | 2017 路径组件文件 |
| Laboratory | UPHOPM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UPHOPM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UPHOPM_J.htm>) | 2017 路径组件文件 |
| Laboratory | UTAS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UTAS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UTAS_J.htm>) | 2017 路径组件文件 |
| Laboratory | UVOC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UVOC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/UVOC_J.htm>) | 2017 路径组件文件 |
| Laboratory | VIC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VIC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VIC_J.htm>) | 2017 路径组件文件 |
| Laboratory | VID_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VID_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VID_J.htm>) | 2017 路径组件文件 |
| Laboratory | VITAEC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VITAEC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VITAEC_J.htm>) | 2017 路径组件文件 |
| Laboratory | VOCWB_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VOCWB_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VOCWB_J.htm>) | 2017 路径组件文件 |
| Questionnaire | ACQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ACQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ACQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | ALQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ALQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ALQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | AUQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/AUQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | BPQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | CBQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | CBQPFA_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQPFA_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQPFA_J.htm>) | 2017 路径组件文件 |
| Questionnaire | CBQPFC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQPFC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CBQPFC_J.htm>) | 2017 路径组件文件 |
| Questionnaire | CDQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CDQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/CDQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DBQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DBQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DBQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DEQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DIQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DIQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DIQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DLQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DLQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DLQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DPQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DPQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DPQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | DUQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DUQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DUQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | ECQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ECQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/ECQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | FSQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FSQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/FSQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | HEQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HEQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | HIQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HIQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HIQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | HOQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HOQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HOQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | HSQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HSQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HSQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | HUQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HUQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/HUQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | IMQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/IMQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/IMQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | INQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/INQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/INQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | KIQ_U_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/KIQ_U_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/KIQ_U_J.htm>) | 2017 路径组件文件 |
| Questionnaire | MCQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/MCQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/MCQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | OCQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OCQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OCQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | OHQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OHQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | OSQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OSQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/OSQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | PAQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | PAQY_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAQY_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PAQY_J.htm>) | 2017 路径组件文件 |
| Questionnaire | PFQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PFQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PFQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | PUQMEC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PUQMEC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/PUQMEC_J.htm>) | 2017 路径组件文件 |
| Questionnaire | RHQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RHQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RHQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | RXQ_DRUG | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1988/DataFiles/RXQ_DRUG.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/1988/DataFiles/RXQ_DRUG.htm>) | S2共享参考字典；实际路径 1988 |
| Questionnaire | RXQ_RX_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RXQ_RX_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RXQ_RX_J.htm>) | 2017 路径组件文件 |
| Questionnaire | RXQASA_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RXQASA_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/RXQASA_J.htm>) | 2017 路径组件文件 |
| Questionnaire | SLQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SLQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SLQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | SMQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | SMQFAM_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQFAM_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQFAM_J.htm>) | 2017 路径组件文件 |
| Questionnaire | SMQRTU_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQRTU_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQRTU_J.htm>) | 2017 路径组件文件 |
| Questionnaire | SMQSHS_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQSHS_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/SMQSHS_J.htm>) | 2017 路径组件文件 |
| Questionnaire | VTQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VTQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/VTQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | WHQ_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/WHQ_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/WHQ_J.htm>) | 2017 路径组件文件 |
| Questionnaire | WHQMEC_J | [XPT](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/WHQMEC_J.xpt>) | [HTML](<https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/WHQMEC_J.htm>) | 2017 路径组件文件 |
