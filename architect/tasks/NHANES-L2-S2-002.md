# NHANES-L2-S2-002 执行卡

状态：用户已批准方案A。本卡承接001被暂停的M2–M3：依赖闭环、机器清单、六文件忠实试点。001保留不可变记录。

【任务卡 NHANES-L2-S2-002 / M2–M3】
目标：完成目标Python3.11依赖安装与真实导入验证，生成并冻结远端机器清单（133组，SHA-256=80466a2f6bc49ed1982c259846071e83ccdafdb6825c120b2fc4fb77ff3e0385），完成六文件忠实入库与保真自测。
点位：[完整计划:23–61](../specs/nhanes-layer2-plan.md#L23-L61)边界、[197–220](../specs/nhanes-layer2-plan.md#L197-L220)方案A变更；代码基于已上传的cli/catalog/download/store/verify/tests骨架继续，禁改普通文档。
改这些：architect/launch/nhanes-layer2/{requirements.txt,cli.py,catalog.py,download.py,store.py,verify.py,tests/,tests/fixtures/}；.artifacts/nhanes-l2-s2-deps-002/（补两个wheel并更新SOURCES.md待补表）；远端仅/home/admin/NHANES授权子目录。
禁改：账本外全部；README.md与全部architect/**文档由架构师写；原项目、系统配置、SSH授权、原服务；真实NHANES数据不入本机仓库。
验收：远端venv内python -B -m unittest discover -s /home/admin/NHANES/app/tests -p "test_*.py" exit0；cli.py verify-links摘要一致；pilot六文件verify overall=pass、RSS峰值≤308465664B、双解码器（pandas与pyreadstat）逐值一致；报告绑定代码/依赖/原件/候选版本与退出码。
注意：pyreadstat改锁1.3.2（1.1.7无cp311 wheel，官方JSON已核），narwhals>=2.0随之入缓存目录；pandas2.2.3+numpy2.1.3+duckdb1.1.3+requests+bs4用已归位/已上传wheel离线安装；单命令>3分钟报进度、单项验收>10分钟停报；不跑无关全仓测试。
计划全文：architect/plans/NHANES-L2-S2-002.json（注册后按需自读）。

## 依赖闭环步骤

1. 在 .artifacts/nhanes-l2-s2-deps-002/ 下载 pyreadstat-1.3.2 cp311 wheel 与 narwhals-2.9.0 py3-none-any wheel（官方URL见SOURCES.md待补表），实测SHA-256与官方JSON值一致后更新SOURCES.md该表并标注“已实测复核”。
2. requirements.txt 改 pyreadstat==1.3.2，补 narwhals==2.9.0，其余不动。
3. 两个新wheel scp到云端 .staging/wheels/，远端sha256sum复核。
4. 云端venv离线安装：--no-index --find-links=/home/admin/NHANES/.staging/wheels 安装 pandas numpy pyreadstat requests beautifulsoup4（duckdb与9个纯Python依赖已装）。
5. 真实import验证：python -c 逐个import并打印__version__，记录import后进程RSS。

## 机器清单与六文件试点

6. cli.py fetch-manifest 生成远端 catalog/manifest.txt（133组，前四列ASCII排序、LF、UTF-8），cli.py verify-links 摘要必须等于冻结值80466a2f…；不一致停下报差异，禁改冻结值凑数。
7. 摘要通过后才允许 cli.py pilot：六文件（DEMO_J/BMX_J/DIQ_J/GLU_J/COT_J/DR1IFF_J）说明页→XPT下载→分块入库→双解码器verify；失败即阻断，不静默继续。
8. 全量133与发布仍关闭，须父会话依M3独立验收另行放行。
