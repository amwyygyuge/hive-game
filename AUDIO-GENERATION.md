# 深层巢穴：音频与配乐生成任务书

> 用途：直接交给能够调用音频生成模型的 Agent。只制作、整理与验收音频，不修改游戏代码。素材交回后，由游戏集成 Agent 接入、校准触发时机和游戏内混音。
>
> 本单依据现有 `src/audio/` 接口编制，是 `music-design.md` 的首批可交付清单，不等同于原需求书约 220 条最终制作预算。

## 1. 交付范围与固定目录

首批 **85 个最终 OGG 文件**：10 条配乐分轨 + 9 条环境循环 + 15 条武器音效 + 21 条怪物提示音 + 30 条共享战斗 / 玩家 / 系统音效。全部有明确的现有接口键；不先生成未被游戏触发的冗余音效。

```text
hive-game/
  AUDIO-GENERATION.md                 本任务书
  audio-production/
    asset-list.json                  机器可读任务索引：85 个 ID、路径、分类
    delivery.json                    制作 Agent 完成后填写的实际交付记录
    masters/                         与运行目录保持相同子目录的 WAV 母带
    candidates/                      候选、备选、未过审素材；不得进入公开部署目录
    previews/                        仅供审听的组合试听，不作为游戏素材
  public/audio/
    music/                           10 个独立音乐 stem
    ambience/                        9 个环境循环
    sfx/
      weapons/                       15 个武器文件
      creatures/                     21 个怪物事件文件
      impacts/                       9 个战斗材质 / 爆炸文件
      player/                        7 个玩家文件
      ui/                            14 个系统 / 拾取 / 结算文件
```

- 以下路径全部相对 `public/audio/`。例如 `music/drone.ogg` 的磁盘路径是 `public/audio/music/drone.ogg`，网页 URL 是 `/audio/music/drone.ogg`。
- **文件名区分大小写。** 文件路径采用小写 kebab-case；接口键保留 `corpseSpider`、`wormRubble`、`gateOpen` 等原始大小写。不要自行改接口键。
- `audio-production/asset-list.json` 是任务索引，不是已生成素材或已生效加载清单。文件放入目录不会自动替换游戏声音，接入由集成 Agent 完成。
- WAV 母带、候选试听、提示词、付费凭证均不放进 `public/`；Vite 会原样发布 `public/` 的全部内容。
- 如果生成工具不能输出 OGG：保留原始无损结果，再转码成 **Ogg Vorbis**。不能把 MP3/WAV 文件改后缀伪装成 OGG。
- 不产出空白文件、占位音、混剪成一条的音效合集；无法生成的项目明确记为缺失。

## 2. 全局制作规范

### 2.1 风格与负面约束

异星地下工业设施；冷灰金属、潮湿混凝土、甲壳与黏液。压抑、近身、克制、有辨识度。声音提供敌情，不能只是恐怖氛围铺底。

全部任务的默认负面提示词：

```text
No speech, no vocals, no chanting, no human screams, no animal roars,
no jump-scare stinger, no orchestral trailer music, no heroic melody,
no unrelated background music, no clipping, no watermark or spoken tag.
```

- 不要求模型模仿某位作曲家或复刻现有游戏原曲；用音色、节奏和空间描述风格。
- 商店也不生成可辨词的人声，统一用电流与无线电静电。放弃原需求书中的模糊人声碎片，避免语音模型引入台词。
- 不烘焙距离衰减、左右移动、穿墙低通、慢动作降调。这些由引擎实时控制。
- 怪物与枪械一律不附带玩家惨叫、命中声或其他敌人的动作。

### 2.2 技术规格

| 项目 | 配乐 | 环境 | 瞬时音效 |
|---|---|---|---|
| 最终编码 | Ogg Vorbis | Ogg Vorbis | Ogg Vorbis |
| 采样率 | 44,100 Hz | 44,100 Hz | 44,100 Hz |
| 声道 | 立体声，低频居中 | 单声道 | 单声道 |
| 时长 | 每条精确 10⅔ 秒 | 每条精确 8 秒 | 以逐项表为准 |
| 循环 | 必须无缝 | 必须无缝 | 不循环；心跳等由引擎重复触发 |
| 单文件硬上限 | 2 MiB | 500 KiB | 150 KiB |
| 建议编码码率 | 160–192 kbps | 80–96 kbps | 80–96 kbps；长音效适当降低 |
| 母带 | WAV PCM 24-bit，44.1 kHz | 同左 | 同左 |

整个 OGG 交付包不超过 60 MiB；音乐 OGG 合计不超过 30 MiB。当前 85 条清单应明显低于此预算。预算不包含私有母带；不要靠极低码率牺牲枪声瞬态来压缩包体。

**循环必须按采样数制作，而不是输入一个近似小数时长：**

- 90 BPM，4/4 拍，4 小节 = 16 拍 = 10⅔ 秒。
- 44,100 Hz 下，每条音乐母带为 **470,400 帧 / 声道**。
- 每条环境母带为 **352,800 帧 / 声道**。
- 引擎校验的是浏览器解码后时长，容差只有 ±2 ms。生成模型写“10.67 秒”不能视为通过。
- 可以生成更长的稳定段，再切出完整四小节；允许轻微时间拉伸和编辑校正，但必须记录。不允许仅裁掉尾巴造成跳拍、截断混响。
- 循环轨不加整体淡入 / 淡出，不带 count-in、开场、结尾或静音头尾。尾音需要环绕处理，让循环边界自然接续。
- 事件音效起音应紧贴开头，清除无意空白；枪声起音偏移建议不超过 5 ms。保留完整自然尾音，末端用极短淡出消除点击，不切掉有效瞬态。

### 2.3 音量与频谱

原需求书的 −14 LUFS 是整体混音参考，**不是每条 stem、每声枪响的归一化目标**。六条各自 −14 LUFS 的音乐叠加会直接过载。

| 内容 | 母带初始目标，接入时再校准 |
|---|---|
| 单条配乐 stem | 约 −28 至 −24 LUFS-I；峰值 ≤ −9 dBTP，保持轨间相对音量 |
| 环境循环 | 约 −32 至 −26 LUFS-I；低存在感、不抢预警 |
| 枪声 / 命中 / 爆炸 | 短音不要硬追 LUFS；通常峰值 −6 至 −3 dBTP，保持动态与尾音 |
| 耳鸣 / 蛾翅粉 / 细小黏液 | 明显低于主战斗效果，禁止逐条峰值归一化到满幅 |
| 整个试听混音 | True Peak ≤ −1 dBTP；没有压限抽吸和刺耳高频 |

- 音乐把 1–4 kHz 的信息位置让给枪声、甲壳和警告；极低频要有可听谐波，不能只在低音炮上有效。
- 金币声可清脆，不用刺耳的高频尖针。耳鸣轻、短，不做持续高能量正弦测试音。
- 拟音干声为主；允许短小材质共鸣，不加大厅长混响。空间化由引擎负责。
- 环境和配乐不要包含具体的沙虫预警、换弹、倒计时、心跳、枪声。它们有各自事件音轨，混在背景里会误导玩家。

## 3. 配乐生成清单：10 条

### 配乐公共提示词

逐文件提示词由下面公共前缀 + 表中独有描述 + 全局负面提示组合。英文供模型直接使用；中文列用于验收。

```text
Create ONE isolated adaptive-game music stem, not a complete song.
Underground alien industrial horror, restrained and tactile, no lead melody.
90 BPM, 4/4, exactly four bars, stable tempo, same downbeat at sample zero.
D tonal center; dark stems use D / A, with restrained minor or dissonant color.
Seamless loop with no intro, outro, count-in, fade-in or fade-out.
Leave generous headroom and space for gameplay sound effects.
Only the requested layer may be audible; do not include other stems.
```

建议同一个制作 Agent / 同一个工程负责全部音乐，共用节拍网格、根音和音色来源。模型不保证分轨同步；**不能把十次独立生成的完整音乐随意叠起来**。优先生成分离声部或同一源工程的 stems；不支持 stems 的模型用于生成可剪辑纹理，再由音频编辑完成时间与调性校正。

除 `warm` 外以 D 为持续中心、避免明显和弦进行；`warm` 使用柔和 D 大调色彩。暖垫会与少量金属层同播，也会在通关与 `win` 叠加，须共同审听。

| 路径 | 接口键 | 独有生成描述 / 验收重点 |
|---|---|---|
| `music/drone.ogg` | `loops.drone` | `Low industrial ventilation drone around D, subtle mechanical beating, cold sub-bass with audible harmonics. No drums, no rhythmic pulse.` 基底气压感，不能像引擎轰鸣遮住所有细节。 |
| `music/pulse.ogg` | `loops.pulse` | `Sparse muted synthetic bass pulses on the 90 BPM grid, D and A, dry and restrained. No drone, pad, percussion kit or heartbeat imitation.` 用节律提供警觉，别做医学心跳。 |
| `music/metal.ogg` | `loops.metal` | `Sparse metallic pipe ticks and short bowed-metal friction, large gaps, mostly non-tonal. No bass, pads or full drum pattern.` 金属颗粒，不可夹杂关门或预警声。 |
| `music/pad.ogg` | `loops.pad` | `Cold thin synthetic pad, D-centered minor tension, slow internal movement, no chord progression, no percussion or bass.` 战斗中的冷压迫，不做主旋律。 |
| `music/rhythm.ogg` | `loops.rhythm` | `Dry industrial percussion stem on the 90 BPM grid, clipped mechanical impacts and restrained kick, urgency without EDM snare buildup. No other instruments.` 能和枪声同时成立，不像一套枪声。 |
| `music/bio.ogg` | `loops.bio` | `Abstract granular organic friction, damp membranes and chitin-like texture, sparse non-vocal gestures on the shared grid. No recognizable creature warning, no screams.` 是抽象生物质感，不是怪物事件合集。 |
| `music/warm.ogg` | `loops.warm` | `Restrained warm D-major synth pad with D F-sharp A, fragile relief inside an abandoned facility. No melody, drums, voices or triumphant resolution.` 商店与通关共用，温暖但不欢快。 |
| `music/worm.ogg` | `loops.worm` | `Geological grinding bass and measured underground pressure impacts on the 90 BPM grid, D center, no two-second warning ramp or emergence crash.` Boss 专用音乐层；与地震预警音严格分离。 |
| `music/slug.ogg` | `loops.slug` | `Very slow viscous bass glissandi resolving around D, heavy damp resonances, no dragging footsteps or liquid splashes, no drums.` 黏重低音滑行，不与实体拖行循环重复。 |
| `music/frenzy.ogg` | `loops.frenzy` | `Additional industrial urgency layer, 180-BPM perceived subdivisions locked to a 90-BPM master grid, restrained high mechanical ticking. Constant tempo, no countdown, no accelerando, no final crash.` 不是独立歌曲；加速感不等于改变速度。 |

### 游戏内组合，不需要另生成这些整曲

| 状态 | 使用素材 |
|---|---|
| 浅层探索 | drone + metal |
| 深层探索 | 更低音量的 drone + pulse + metal，越深越安静 |
| 警觉 | drone + pulse + metal + bio，心跳由独立系统触发 |
| 战斗 | drone + pulse + metal + pad + rhythm + bio |
| 商店 | warm + 极低音量 metal |
| 沙虫 | drone + pulse + metal + rhythm + bio + worm |
| 蛞蝓 | drone + pulse + metal + pad + bio + slug |
| 开门狂暴 | drone + pulse + metal + rhythm + bio + frenzy；倒计时蜂鸣独立 |
| 死亡 / 通关 | 死亡各层淡出；通关 warm 与 win 一次性提示 |

另导出 `audio-production/previews/combat.wav`、`exploration.wav`、`boss-worm.wav`、`extraction.wav` 审听组合。它们不计入 85 个游戏文件、不放进 `public/`，不作为运行时整曲接入。

## 4. 环境循环：9 条，每条精确 8 秒

公共前缀：

```text
An isolated seamless eight-second mono game ambience loop, close and dry,
underground industrial alien facility, subtle natural variation, no obvious
repeating phrase, no speech, no music, no discrete gameplay warnings.
```

| 路径 | 接口键 | 独有生成描述 |
|---|---|---|
| `ambience/air.ogg` | `loops.air` | `Low ventilation airflow through worn industrial ducting, soft broadband texture, no motor start or stop.` |
| `ambience/drips.ogg` | `loops.drips` | `Sparse irregular small water drops in damp concrete, short restrained reflections, no rain or stream.` |
| `ambience/electric.ogg` | `loops.electric` | `Failing electrical ballast, intermittent tiny fizz and soft transformer hum, no loud arcing impacts.` |
| `ambience/flies.ogg` | `loops.flies` | `Small cloud of flies around organic remains, irregular fine buzzing, no human voices, not a giant wasp.` |
| `ambience/slime.ogg` | `loops.slime` | `Small viscous bubbles and slow membrane tension in an organic puddle, subdued and damp.` |
| `ambience/shop.ogg` | `loops.shop` | `Steady fluorescent hum with very faint radio static, slightly warmer and calmer, absolutely no speech fragments.` |
| `ambience/swarm.ogg` | `loops.swarm` | `Many tiny chitin feet rubbing and skittering, diffuse density, no isolated attack snap or warning cue.` |
| `ambience/worm-rubble.ogg` | `loops.wormRubble` | `Continuous subterranean grit grinding and low rock pressure, stable intensity, no emergence transient or warning crescendo.` |
| `ambience/slug-drag.ogg` | `loops.slugDrag` | `Continuous massive wet body dragging slowly over rough floor, sticky stretch and release, no vocalization.` |

`swarm`、`wormRubble`、`slugDrag` 是带位置的生物环境信息，虽然在 ambience 文件夹中，当前引擎将它们送入音效总线。不要按目录名自行调整混音归属。

## 5. 武器音效：15 条，优先制作

公共前缀：

```text
One isolated dry mono first-person game weapon sound, immediate onset,
crisp tactile mechanical detail, powerful but controlled transient,
no music, no voice, no bullet impact, no enemy hit, no room reverb,
no extra shots, no stereo panning, complete short natural decay.
```

**连发武器仍生成单发。** SMG 每秒 10 发、脉冲每秒 11 发由程序触发；不能交付长连射音，否则重叠后变成噪声。霰弹是一声同时开火，不是八声枪响。

| 路径 | 接口键 | 目标时长 | 独有生成描述 |
|---|---|---|---|
| `sfx/weapons/pistol-fire.ogg` | `effects.gun.pistol` | 0.25–0.45 s | `Single compact pistol shot, sharp crack, compact low-mid punch and a tiny slide clack; short tail.` |
| `sfx/weapons/pistol-suppressed.ogg` | `effects.quiet.pistol` | 0.2–0.4 s | `Single suppressed pistol shot, muted pressure thump and clear slide action, no bright crack.` |
| `sfx/weapons/pistol-reload.ogg` | `effects.reload.pistol` | **0.90 s** | `One complete fast pistol reload: magazine release, insertion, slide seating; final lock before the end.` |
| `sfx/weapons/smg-fire.ogg` | `effects.gun.smg` | 0.12–0.22 s | `ONE compact SMG discharge, tight percussive snap, small bolt cycle, extremely short decay, no burst.` |
| `sfx/weapons/smg-suppressed.ogg` | `effects.quiet.smg` | 0.1–0.2 s | `ONE suppressed SMG discharge, dry mechanical chatter and soft gas puff, no burst.` |
| `sfx/weapons/smg-reload.ogg` | `effects.reload.smg` | **1.40 s** | `Complete box-magazine SMG reload, magazine out and firmly seated replacement, brief charging handle.` |
| `sfx/weapons/shotgun-fire.ogg` | `effects.gun.shotgun` | 0.45–0.75 s | `One heavy shotgun discharge, broad low-mid impact, textured gas release, short chamber mechanics; no pellet hits.` |
| `sfx/weapons/shotgun-suppressed.ogg` | `effects.quiet.shotgun` | 0.35–0.65 s | `One suppressed heavy shotgun discharge, dense low pressure puff, preserved mechanical character, reduced sharp top end.` |
| `sfx/weapons/shotgun-reload.ogg` | `effects.reload.shotgun` | **2.20 s** | `Compact stylized full shotgun reload, several clean shell insertion clicks and final chamber action, complete within the specified time.` |
| `sfx/weapons/pulse-fire.ogg` | `effects.gun.pulse` | 0.15–0.3 s | `ONE industrial pulse-machinegun shot, metallic punch with a brief electrical coil buzz, not a laser melody.` |
| `sfx/weapons/pulse-suppressed.ogg` | `effects.quiet.pulse` | 0.12–0.25 s | `ONE damped pulse-machinegun shot, muted mechanical hit and short low electrical fizz, no bright laser tone.` |
| `sfx/weapons/pulse-reload.ogg` | `effects.reload.pulse` | **2.00 s** | `Heavy machinegun feed or power-cell replacement, metal latch, seated ammunition assembly, final locking clunk.` |
| `sfx/weapons/rocket-fire.ogg` | `effects.gun.rocket` | 0.6–1.1 s | `One rocket launch, ignition thump and short rushing exhaust, no distant explosion or impact.` |
| `sfx/weapons/rocket-suppressed.ogg` | `effects.quiet.rocket` | 0.5–0.9 s | `Stylized sci-fi gas-damped rocket launch, muffled ignition and reduced exhaust, no explosion.` 这是现有通用消音器规则的风格化音色，不宣称真实火箭消音。 |
| `sfx/weapons/rocket-reload.ogg` | `effects.reload.rocket` | **2.60 s** | `One complete launcher reload: tube handling, round insertion, latch closure, final safety mechanism.` |

换弹母带按基准时长对齐；升级加速由引擎变速。建议容差 ±10 ms，最后一个关键上膛动作应在时长内完成。不要另生成加速版。

## 6. 怪物事件音：21 条

首批统一使用 **`effects.alert.<kind>`**，这是当前 `enemyCue` 事件的默认消费键；它并不只代表“仇恨警报”，也可能是产卵、发射、电击或攻击前动作。文件描述按实际可用的身体动作制作，不做全局惊吓音。

`cue.<kind>` 接口也存在，但目前不是每种怪物都有持续低强度 cue 触发。**首批不为 21 个 cue 键再复制一套文件。** 后续接入方负责按事件状态完善常态 / 攻击提示区分，不能把文件存在误认为触发逻辑完整。

公共前缀：

```text
One isolated mono non-human creature body-mechanics sound for a survival
shooter. Dry tactile chitin, membrane, fluid or friction only, distinctive
and readable against gunfire, no voice, no roar, no jumpscare blast,
no music, no baked distance or panning. Only the described action.
```

| 路径 | 接口键后缀（前缀 `effects.alert.`） | 时长 | 独有生成描述 / 时机约束 |
|---|---|---|---|
| `sfx/creatures/bug-alert.ogg` | `bug` | 0.5–0.8 s | `Rapid light chitin foot skitters with one dry mandible click, small hard-shelled insect.` |
| `sfx/creatures/aphid-alert.ogg` | `aphid` | **0.50 s** | `Swelling pressurized liquid sac, rising air-and-fluid strain over half a second; no explosion.` 预警必须从开头就听见，不在最后才起音。 |
| `sfx/creatures/parasite-alert.ogg` | `parasite` | 0.35–0.6 s | `Small sticky attachment snap and wet suction pulse, much smaller and quieter than the aphid warning.` |
| `sfx/creatures/centipede-alert.ogg` | `centipede` | 0.8–1.2 s | `A travelling wave of stone-like segmented leg taps and shell grinding, sequential not simultaneous.` |
| `sfx/creatures/queen-alert.ogg` | `queen` | 0.9–1.4 s | `Heavy abdominal membrane contraction and viscous egg release, low damp body pressure, no vocal sound.` |
| `sfx/creatures/cocoon-alert.ogg` | `cocoon` | 0.8–1.0 s | `Taut egg membrane pulsing faster, slight internal wet movement, restrained final membrane crack.` |
| `sfx/creatures/spider-alert.ogg` | `spider` | **0.20 s** | `Very brief fine body-hair friction and leg tension before a leap, near-silent but discernible.` 不做日常爬行循环。 |
| `sfx/creatures/corpse-spider-alert.ogg` | `corpseSpider` | 0.2–0.35 s | `One dry brittle carapace click as a motionless spider unfolds, no buildup, controlled transient.` 装死阶段不播放。 |
| `sfx/creatures/wasp-alert.ogg` | `wasp` | 0.5–0.7 s | `Brief wingbeat buzz rising in pitch with a tiny stinger release tick, insect mechanical buzzing, no voice.` |
| `sfx/creatures/bat-alert.ogg` | `bat` | 0.5–0.8 s | `A few audible high-frequency echolocation-like ticks and soft leathery wing flicks, no bat shriek.` 不能只含人耳听不到的超声频段。 |
| `sfx/creatures/mantis-alert.ogg` | `mantis` | **0.10 s** | `One razor-fast thin scythe-arm air slice with a dry joint click, immediate attack onset.` |
| `sfx/creatures/crab-alert.ogg` | `crab` | 0.4–0.6 s | `Three hard lateral leg clicks and a small shell joint creak, not a bullet ricochet.` 挡弹声另用 armor。 |
| `sfx/creatures/beetle-alert.ogg` | `beetle` | **0.80 s** | `Rising compressed shell strain and leg bracing for a straight charge, no hoof run or collision at the end.` 按蓄力窗制作，不沿用旧合成版的冲锋脚步。 |
| `sfx/creatures/raptor-alert.ogg` | `raptor` | 0.35–0.6 s | `Sharp claw scrape on concrete with a tiny non-vocal air expulsion, agile animal movement, no dinosaur roar.` |
| `sfx/creatures/moth-alert.ogg` | `moth` | 0.3–0.5 s | `Extremely faint powdery wing flutter, fine dry dust texture, intimate and nearly silent.` 只近距离使用，绝不做可远闻警报。 |
| `sfx/creatures/ghoul-alert.ogg` | `ghoul` | 0.6–0.9 s | `One heavy wet step and dry jaw-bone opening click, blind non-human scavenger, no breathing voice or growl.` |
| `sfx/creatures/jellyfish-alert.ogg` | `jellyfish` | 0.5–0.9 s | `Soft water-body squeeze followed by compact electrical tentacle fizz, subtle and organic.` |
| `sfx/creatures/mimic-alert.ogg` | `mimic` | 0.35–0.6 s | `Abrupt small shell unfolding and hard shell crack, contained surprise without a loud stinger.` 只暴露时用；不包含电池拾取音。 |
| `sfx/creatures/eel-alert.ogg` | `eel` | **0.35 s** | `Short water slide and restrained pipe-pressure scrape before an eel strike, immediate audible onset, no delayed bite.` 当前触发在突刺前；不是已咬到玩家的声音。 |
| `sfx/creatures/worm-alert.ogg` | `worm` | **2.00 s** | `Ground grit beginning to crack immediately, deep rising geological vibration over exactly two seconds, audible midrange rubble, no emergence explosion.` 接入时只用于地下预警，不在出土时重播整段。 |
| `sfx/creatures/slug-alert.ogg` | `slug` | 0.7–1.1 s | `One massive viscous body contraction with sticky membrane release, slow and low, no voice.` 与连续拖行循环区分。 |

静默怪的“静默”靠**不触发**维持，不交付纯静音 OGG。21 个文件只描述它们该发声的那个动作。

## 7. 共享战斗 / 玩家 / 系统音效：30 条

公共前缀使用“isolated dry mono game sound, one event, no music or voice, immediate purposeful onset, complete short tail”。`win`、`death`、`upgrade` 等明确带音高的 UI 项允许表中要求的短合成音型，但不是完整配乐。

### 7.1 命中、击杀、处决与爆炸：9 条

| 路径 | 接口键 | 时长 | 独有生成描述 |
|---|---|---|---|
| `sfx/impacts/hit-shell.ogg` | `effects.hit.shell` | 0.15–0.25 s | `A projectile cracking a chitin shell, bright dry fracture with a small body thud; no gunshot.` |
| `sfx/impacts/hit-flesh.ogg` | `effects.hit.flesh` | 0.15–0.3 s | `Compact wet organic impact with a restrained low thump, no scream, no excessive splatter.` |
| `sfx/impacts/armor.ogg` | `effects.armor` | 0.2–0.45 s | `Hard projectile deflection off dense shell armor, clear short metallic-chitin ping, less bodily than a successful hit.` 必须盲听区别于 hit-shell。 |
| `sfx/impacts/death-shell.ogg` | `effects.death.shell` | 0.4–0.65 s | `Chitin carapace collapse, several descending small fragments and a soft grounded body fall.` |
| `sfx/impacts/death-flesh.ogg` | `effects.death.flesh` | 0.4–0.7 s | `A heavy non-human soft body falling with brief damp tissue movement, no vocalization.` |
| `sfx/impacts/death-burst.ogg` | `effects.death.burst` | 0.6–0.9 s | `A pressurized organic sac rupturing into wet droplets, biological burst not a fuel explosion.` |
| `sfx/impacts/sever.ogg` | `effects.sever` | 0.25–0.4 s | `One decisive brittle joint break and short tearing tissue release, sharp readable snap.` |
| `sfx/impacts/execute.ogg` | `effects.execute` | **0.55–0.60 s** | `Strong close-range chitin and bone-like crushing impact with a deep compact body thud, gratifying and brief, no voice or reward chime.` 主要冲击在前 150 ms；不要制作冗长血腥动画音。 |
| `sfx/impacts/explosion.ogg` | `effects.explosion` | 1.5–2.5 s | `Contained industrial fuel explosion, punchy low-mid blast and short debris decay, controlled sub-bass, no long cinematic rumble.` 火箭与油桶当前共用。 |

### 7.2 玩家：7 条

| 路径 | 接口键 | 时长 | 独有生成描述 |
|---|---|---|---|
| `sfx/player/hurt.ogg` | `effects.hurt` | 0.25–0.45 s | `Brief muffled bodily impact and low pressure thump, no human pain voice.` |
| `sfx/player/tinnitus.ogg` | `effects.tinnitus` | 1.0–1.7 s | `Very quiet short high ringing with gentle natural decay, restrained non-piercing ear-ringing texture, no loud sine sweep.` 不做正常音效同峰值归一化。 |
| `sfx/player/dash.ogg` | `effects.dash` | 0.15–0.35 s | `Short clothing and gear movement with a quick air swish, grounded physical dash, no magical teleport.` |
| `sfx/player/step-metal.ogg` | `effects.step.metal` | 0.2–0.3 s | `ONE boot step on a worn metal floor plate, tight sole impact and restrained short ring.` |
| `sfx/player/step-concrete.ogg` | `effects.step.concrete` | 0.15–0.25 s | `ONE boot step on damp concrete, dull sole impact and tiny grit, no metal ringing.` |
| `sfx/player/step-slime.ogg` | `effects.step.slime` | 0.2–0.35 s | `ONE boot step in shallow viscous slime, short sticky suction, no long squelch trail.` |
| `sfx/player/heartbeat.ogg` | `effects.heartbeat` | **0.45 s** | `ONE restrained heartbeat cycle: low lub followed by softer dub about 0.19 seconds later, clean short decay, no breathing or monitor beep.` 不是一段心跳节奏；心率由游戏改变。 |

### 7.3 UI、拾取、结算：14 条

| 路径 | 接口键 | 时长 | 独有生成描述 |
|---|---|---|---|
| `sfx/ui/coin.ogg` | `effects.coin` | 0.15–0.32 s | `One clean small metallic resource pickup tick, satisfying but subtle, stable base pitch, no upward arpeggio.` 连捡升调由程序处理。 |
| `sfx/ui/ammo.ogg` | `effects.ammo` | 0.25–0.4 s | `Short ammunition box rattle and positive small latch click, no reload sequence.` |
| `sfx/ui/health.ogg` | `effects.health` | 0.5–0.9 s | `Gentle brief synthetic restorative confirmation, warm two-tone interval around D and A, no voice.` |
| `sfx/ui/battery.ogg` | `effects.battery` | 1.5–2.3 s | `Battery extraction and low electrical charge hum with a brief power disconnect texture, no monster or dramatic sting.` |
| `sfx/ui/gate.ogg` | `effects.gate` | 2.5–3.8 s | `Heavy gate power engagement, relays and industrial servo motor starting, no final open clang, no countdown beeps.` 电池安装并启动闸门时使用，不做 30 秒整段。 |
| `sfx/ui/gate-open.ogg` | `effects.gateOpen` | 1.2–1.8 s | `Heavy industrial gate completes travel and locks open, short metal mechanism settle, no startup sequence.` |
| `sfx/ui/countdown.ogg` | `effects.countdown` | 0.12–0.18 s | `ONE clean restrained industrial countdown beep at a stable base pitch, no rhythm or numbers.` 程序控制重复和最后几秒升调。 |
| `sfx/ui/win.ogg` | `effects.win` | 3–5 s | `Brief quiet warm D-major synth resolution, fragile survival relief, no triumphant melody, no drums or choir.` 与 warm stem 叠加审听，不制作十秒整段淡出。 |
| `sfx/ui/death.ogg` | `effects.death` | 0.8–1.2 s | `Single restrained low pressure thud dissolving into silence, no scream, no jumpscare, no music buildup.` |
| `sfx/ui/upgrade.ogg` | `effects.upgrade` | 0.7–1.2 s | `Short tactile selection click and restrained rising synthetic confirmation around D and A, a clear sense of adaptation.` 当前在选定升级时触发，不做翻三张卡的长动画。 |
| `sfx/ui/purchase.ogg` | `effects.purchase` | 0.6–1.0 s | `Brief resource-token clatter followed by a compact weapon-latch confirmation, one completed purchase.` |
| `sfx/ui/combo.ogg` | `effects.combo` | 0.4–0.9 s | `Short low restrained three-note industrial reward motif, consistent base pitch, no spoken number or crowd.` 10 / 25 / 50 连击共用、由程序升调。 |
| `sfx/ui/adrenaline.ogg` | `effects.adrenaline` | 0.8–1.5 s | `Short downward pressure sweep and subdued internal energy surge, no heartbeat bed, no simulated slowed gunfire.` 全场低通和降速由 DSP 完成。 |
| `sfx/ui/empty.ogg` | `effects.empty` | 0.08–0.15 s | `ONE dry empty-weapon trigger and firing mechanism click, immediately readable in silence, no gunshot.` |

## 8. 制作优先级、候选与分工

### 第一优先：射击手感

先生成 pistol / smg / shotgun / pulse / rocket 的单发与消音版、9 条 impacts、empty、reload、三种脚步。每种枪至少生成 3 个候选，人工挑一个最佳放入最终路径，其余保留在 `candidates/`。

审听必须模拟真实射速，而不是只听孤立单发：

- 手枪 4/s；SMG 10/s；霰弹 1.4/s；脉冲 11/s；火箭 0.8/s。
- SMG / 脉冲连射时每一发应清楚，不出现持续蜂鸣、尖啸累积或巨大混响。
- 组合“开火 → 命中甲壳 / 命中软组织 / 被甲壳挡住”必须能盲听区别；不能三个版本只差音量。
- 爆炸不要包含前置发射声，否则火箭开火会被重复播放。
- 处决只体现这一击；回血和弹药的收益以界面反馈为准，不混进金币和升级声音。

### 第二优先：声音指引玩法

沙虫、酸爆蚜、跳蛛、锹甲、排水鳗预警；心跳、battery、gate、gate-open、countdown。按表中的时间窗剪辑，先保语义与时机，再追求复杂质感。

### 第三优先：整套音乐、环境与其余怪物

全部音乐由同一制作负责人统一网格、调性和响度；环境 / 怪物可以分任务并行生成，但使用本任务书的统一前缀。最终仍由一人做跨文件审听。

### 随机变体

第一批最终目录每个键只放一个选定版本。现有外部替换接口每个键接收一个 URL，不会自动扫描 `_02`、`_03`。可以额外制作枪声、脚步、受击声各 3 个候选，但先留在 `audio-production/candidates/` 并记录；等接入 Agent 增加明确的随机变体加载后再发布。不要复制同一段波形冒充变体。

## 9. 制作 Agent 的验收与交付记录

### 文件级检查

1. 对照 `audio-production/asset-list.json`，85 个 ID 和文件路径逐一匹配，无重名覆盖。
2. 用音频探测工具验证真实 codec、采样率、声道、时长、文件体积。母带不能削波。
3. 循环反复连续播放至少三轮，无点击、节拍错位、能量骤变、每轮开头明显吸气 / 重启。
4. 同时播放所有战斗 stems，再加入 10/s SMG 与怪物预警；没有过载，预警仍可辨认。
5. mono 折叠后音乐不空心，低频不抵消；定位音效本来就交单声道。
6. 手机 / 笔记本扬声器也能听出关键预警；耳机中无刺耳高频和突然爆音。
7. 声音要真实符合表中事件；模型名称与提示词正确不等于声音正确。
8. 生成失败、技术合格但听感不合格、授权待确认都写入记录，不作为完成项。

循环自动化检查与人工审听是两个不同状态，必须分别填写。可以用 ffprobe / ffmpeg / 音频编辑器；不要声称生成模型天然保证了精确节拍、无缝循环、响度或商用许可。

### `audio-production/delivery.json` 的记录格式

制作 Agent 创建实际交付记录；下面仅是字段示例，不是已经存在或已通过的结果：

```json
{
  "version": 1,
  "assets": [
    {
      "id": "effects.gun.pistol",
      "file": "public/audio/sfx/weapons/pistol-fire.ogg",
      "master": "audio-production/masters/sfx/weapons/pistol-fire.wav",
      "status": "accepted",
      "model": "实际使用的模型与版本",
      "jobId": "生成任务 ID",
      "prompt": "完整实际提示词",
      "seed": null,
      "source": "生成来源与日期",
      "license": "实际适用条款及链接；不是猜测",
      "edits": ["实际发生的裁切 / 时间拉伸 / 降噪 / 转码步骤"],
      "codec": "vorbis",
      "sampleRate": 44100,
      "channels": 1,
      "durationSeconds": 0.35,
      "fileBytes": 12345,
      "truePeakDbtp": -4.0,
      "integratedLufs": null,
      "loopChecked": false,
      "listened": true,
      "notes": "实际验收说明"
    }
  ],
  "missing": [],
  "rejected": []
}
```

所有测量值填实测；没有测量就填 `null` 并说明，不能照抄例子。`accepted` 只能用于技术与审听都通过的项目；不能审听就使用 `needs-review`。不写 API key、账号密钥、私有下载令牌。

## 10. 交回后的接入责任

```mermaid
flowchart LR
  Generate[模型生成候选] --> Edit[选样 / 时间与循环编辑]
  Edit --> QC[格式检查 + 实际审听]
  QC --> Delivery[固定目录 OGG + 私有 WAV + delivery.json]
  Delivery --> Integrate[游戏 Agent 接入 manifest 与事件时机]
  Integrate --> Mix[射速 / 方位 / 叠轨 / 混音验证]
```

集成 Agent 在素材交回后负责：

- 将 85 个选定文件映射到现有 `AudioManifest.loops` / `effects`，不依赖猜文件名。
- 复核真实文件和授权记录；在浏览器解码验证全部循环，而不只看容器 duration 标签。
- 调整音乐与事件增益，验证慢动作、静音、暂停、首轮开火与资源释放。
- 审核当前 `enemyCue` 的具体状态触发：沙虫两秒预警不得在出土时重播；静默怪不能因补了音频就获得持续警报。需要的事件细分由游戏 Agent 修改，不让音频制作 Agent改玩法。
- 当前怪物 `alert` 是较粗粒度接口；进一步扩展逐怪受击 / 死亡、攻击变体时，再制定新键与新清单，不用重命名本次已验收素材。
- 改善外部素材就绪前的加载反馈、避免未使用资源进入首屏预算；不把所有候选 WAV 打进游戏。

**现在的制作任务到“素材按目录交付 + 真实交付记录”为止；不提前声称音频已接入游戏。**

## 11. 可直接转发给音频 Agent 的指令

> 阅读项目根目录 `AUDIO-GENERATION.md` 和 `audio-production/asset-list.json`。调用可用音频 / 音乐生成模型，按任务书完成首批 85 个最终素材。优先制作射击与命中反馈；音乐必须为独立、可同步叠加的 90 BPM / 4 小节 stems，不能用整曲替代。最终 Ogg Vorbis 放入指定 `public/audio/` 路径；WAV 母带、候选和组合试听放入 `audio-production/` 对应目录。按真实测量、实际审听和真实许可填写 `audio-production/delivery.json`。不能完成的文件明确记录缺失，禁止静音占位、复制伪变体和伪造验收。不要修改 TypeScript、游戏配置或触发逻辑，完成后只报告交付文件、缺失项、试听结论和授权风险。
