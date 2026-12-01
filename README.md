# HIVE / BELOW · 地表封锁区

单张地表封锁街区的单人斜俯视生存射击。杀怪攒金币、购买武器、升级三选一，集齐六块电池，守住开门倒计时并穿过出口。每拔走一块电池，对应街区就更黑、虫群就更狂暴。地图由开放街道、中央广场、两座电池院、孵化丘与北侧挖掘场组成；12 栋整楼与全部环境道具均在场。

## 地图

单张 80×80 地表封锁街区，地面默认全开放，只有建筑体块与两条撤离/巢门线有碰撞。

- **撤离大道**（8.5 m）南北贯穿南门补给区、中央广场与北侧双岔；**横街**（7.5 m）东西贯通四个街区。
- **西/东巷**（5 m）通两块探索电池；**巢母院支路**（6.5 m）弧形进入两个电池院；中央广场是 22×18 m 的多方向接敌区。
- 12 栋整楼全部上场：指挥楼、居住穹顶、维修库、车库、瞭望塔、机库、反应堆、筒仓、砖仓、码头仓、碉堡、发电机房；孵化丘是有机地标。
- 六块电池：两块探索、三块蚁后精英守卫、一块沙虫掉落；蛞蝓守住北侧巢门，退回南门守住最后 30 秒。
- 街道是连续地面贴图，不再由 1 m 墙体围出矩形房间；灯具沿街布置，拔掉哪块电池对应街区先暗。

## 本地启动

需要支持 WebGL 2 / Web Audio 的桌面浏览器、Node.js 与 pnpm，以及本地 `assets-tuned/` 模型。

```sh
pnpm install
pnpm dev
```

本机打开 http://127.0.0.1:5151 ；同一局域网内的其他设备用终端打印的 Network 地址（http://<本机内网 IP>:5151）访问。模型加载完成后点击「进入街区」，同时解锁浏览器声音。

```sh
pnpm check    # TypeScript 静态检查
pnpm test     # 玩法与主引擎回归测试
pnpm build    # 检查类型并生成 dist/
pnpm preview  # 预览生产构建
pnpm bench   # 秒级空间查询与模拟微型基准
```

## 操作

| 输入 | 操作 |
|---|---|
| WASD | 移动 |
| 鼠标 / 左键 | 瞄准 / 射击 |
| R / 空格 | 换弹 / 冲刺 |
| E | 电池、商店、大门、防火门交互 |
| F | 近身处决，回复生命与弹匣 |
| Q | 满槽释放肾上腺素 |
| 1–5 | 切换已购买武器 |
| Tab / Esc | 展开战术地图 / 暂停 |

商店不是安全区。升级选择会暂停战斗，打开商店不会。页面失焦自动暂停，回来后主动继续。

右上「设置」可保存画质、镜头震动及自定义键位；「声音」可保存三路音量与静音。默认键位如上，Esc / Tab / 数字 1–5 保留。

开发模式按 **F2** 打开战斗调试工具：固定种子、选择敌人与武器、输入录制 / 回放、碰撞与路径可视化、资源基线及 WebGL 故障恢复测试。生产构建不包含这些开发工具。

### 本地生成音频

开发模式在首次解锁声音时读取 `audio-production/local-manifest.json`，只替换其中列出的音效与环境循环；音乐仍使用现有合成分轨。原始 MP3 保留在 `audio-production/sources/`，转换后的 OGG 位于 `audio-production/runtime/`，派生 WAV 位于 `audio-production/masters/`。这些 WAV 是有损源的编辑导出，不是原始无损母带；升采样不能恢复源文件缺失的频率信息。

逐项实测、未接入原因与编辑步骤见 `audio-production/delivery.json`。本地候选仍需人工审听，`needs-review` 不代表正式验收；需要大幅时间压缩或事件重组选样的源文件不强行接入，继续使用原合成音。环境的精确帧数和边界处理也不等于听感验收。

当前本地清单包含 28 条音效、8 条环境循环；其余 38 条音效、`flies` 环境循环和全部 10 条音乐保留原合成音。没有生成额外的枪声随机变体。

重新整理需要 `ffmpeg`、`ffprobe`、`rubberband` CLI，以及 Python 的 `numpy scipy soundfile pyloudnorm pyrubberband`（libsndfile 须支持 Vorbis）：

```sh
python3 -m venv .venv-audio
.venv-audio/bin/pip install numpy scipy soundfile pyloudnorm pyrubberband
.venv-audio/bin/python scripts/prepare-local-audio.py --update-delivery
```

授权尚未确认：生成音频仅供本地评估，不放入 `public/`，生产构建不加载本地清单，也不打包这些 OGG。不要手动复制进公开目录或部署；确认许可并完成审听后再进行正式发布接入。

## 实现与扩展

- TypeScript + Three.js；调参后的本地 GLB、骨骼动画和程序化攻击 / 死亡反馈。
- 领域模拟与渲染、音频、UI 分离；固定步长推进，经快照和事件协作。
- 共享空间索引与体型净空导航、慢动作时钟与渲染插值、按实体 ID 的命中反馈、霰弹合并、限幅停顿、静态尸体批处理与弹壳碎片池。
- 核心资源优先加载、后台预载、失败重试、WebGL 恢复；资源未就绪时不推进战斗。
- Web Audio 合成分层配乐与方位拟音；正式音频可在音频边界替换。
- 机制和内容状态、扩展步骤、验收方法见 **[DEVELOPMENT.md](DEVELOPMENT.md)**，后续 Agent 从这里开始。

## 策划与资源依据

- [design-v3.md](design-v3.md)：整体策划、机制、数值与画风。
- [music-design.md](music-design.md)：正式音乐和声音制作规格。
- [AUDIO-GENERATION.md](AUDIO-GENERATION.md)：交给音频生成 Agent 的 85 项制作清单，包含固定目录、逐文件提示词、时长与验收标准；机器索引见 [audio-production/asset-list.json](audio-production/asset-list.json)。
- [assets-tuned/TUNING.md](assets-tuned/TUNING.md)：62 个本地模型的调参记录，以此处烘焙尺寸为准。
- [assets/ASSETS.md](assets/ASSETS.md)：初期资源调研清单；其中下载进度早于完整本地资源。
- [reference/preview.html](reference/preview.html)：早期 CDN 模型预览，不是当前游戏入口。

## 许可证与发布

Polyfork 模型遵循其许可。原始清单标注可商用、免署名、禁止再分发素材文件本身。不要将 `assets-tuned/` 或构建产物当成独立素材包发布；公开部署前自行复核网站运行分发方式是否符合当前许可。

模型通过本地打包接入，不需要游戏运行时访问 Polyfork CDN。缺失模型时应恢复授权资源，不能用占位物冒充完成。仓库中的音乐需求书描述正式制作目标，不代表约 220 条成品音频已经完成。
