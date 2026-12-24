# Terpsi · Blender 模型制作与导出说明

**语言：** [English](BLENDER_MODEL_GUIDE.md) | **简体中文** | [日本語](BLENDER_MODEL_GUIDE.ja.md)

本文档基于 Terpsi 当前运行时源码整理（涵盖核心人形骨骼、30 指手势、次级弹簧物理、面部表情/口型、Foot IK 与内嵌动画），按本规范导出的自包含 `.glb` 可与内置角色获得一致的动作流畅度与互动表现。

---

## 1. 坐标、朝向、缩放与初始姿态

| 项目 | 规范要求 | 说明 |
| --- | --- | --- |
| **正面朝向** | Blender 中面向 **`-Y`**（导出 glTF `+Y Up` 后即面向 **`+Z`**） | 角色解剖学**左侧（`.L`）**在导出后的 **`+X`** 方向；Terpsi 会自动镜像匹配屏幕左右 |
| **原点位置** | 双脚鞋底最低点贴合 **`Z = 0`**，左右居中（`X = 0`） | 运行时虽会自动归一化到身高 `1.62m`，但贴地能让 `Foot IK` 与地面影子最准 |
| **绑定姿态** | **对称 T-Pose 或 A-Pose**（推荐 **T-Pose** 或 **30°–45° 自然下垂 A-Pose**） | 双臂伸直、双腿垂直微开；不要带弯肘、含胸或歪胯 |
| **变换归零** | 导出前对 Mesh 与 Armature 执行 `Ctrl + A → All Transforms` | 确保 `Scale = (1, 1, 1)`，不要留负缩放（Mirror 修改器必须提前 Apply） |
| **不要带地板** | 删除测试地面 / 展台底座 | 运行时虽会尝试隐藏大扁平底座，但干净导出最稳妥 |

---

## 2. 骨骼结构与命名规范

Terpsi 会自动去掉骨骼名后缀数字（如 `_01`）、去掉 `Bip001`/`mixamorig` 前缀并转小写再匹配。**最推荐直接沿用 Blender 标准 `.L` / `.R` 命名（与 VRM/Unity 一致）**。

### 2.1 22 根核心人形骨骼（必须为蒙皮骨骼，全部在 `Skin` 中）

```text
Hips
├── Spine
│   └── Chest
│       └── UpperChest               （可选，但强烈建议保留，弯腰/呼吸更自然）
│           ├── Neck
│           │   └── Head
│           ├── Shoulder.L / .R      （强烈建议保留，抬手时锁骨自动上提避免穿模）
│           │   └── UpperArm.L / .R
│           │       └── LowerArm.L / .R
│           │           └── Hand.L / .R
│           │               └── [30 根手指骨骼]
├── UpperLeg.L / .R
│   └── LowerLeg.L / .R
│       └── Foot.L / .R
│           └── Toe.L / .R
```

| 槽位 | 推荐 Blender 命名 | 也兼容的别名 | 是否必需 |
| --- | --- | --- | --- |
| 胯/骨盆 | `Hips` | `Pelvis`, `Hip`, `LowerBack`, `センター` | **必需** |
| 腰椎 | `Spine` | `Spine_01`, `Spine1`, `Torso`, `上半身` | **必需** |
| 胸 | `Chest` | `Spine_02`, `Spine2`, `Thorax`, `上半身2` | 推荐 |
| 上胸 | `UpperChest` | `Spine_03`, `Spine3`, `上半身3` | 推荐 |
| 颈 | `Neck` | `Neck_01`, `首` | 推荐 |
| 头 | `Head` | `頭` | **必需** |
| 锁骨 | `Shoulder.L` / `Shoulder.R` | `Clavicle.L/R`, `Collar.L/R`, `左肩/右肩` | 推荐 |
| 上臂 | `UpperArm.L` / `UpperArm.R` | `Arm.L/R`, `左腕/右腕` | **必需** |
| 前臂 | `LowerArm.L` / `LowerArm.R` | `ForeArm.L/R`, `Elbow.L/R`, `左ひじ/右ひじ` | **必需** |
| 手腕 | `Hand.L` / `Hand.R` | `Wrist.L/R`, `左手首/右手首` | **必需** |
| 大腿 | `UpperLeg.L` / `UpperLeg.R` | `Thigh.L/R`, `UpLeg.L/R`, `左足/右足` | **必需**（缺了会降级为 `partial` 并禁用 Foot IK） |
| 小腿 | `LowerLeg.L` / `LowerLeg.R` | `Calf.L/R`, `Shin.L/R`, `Knee.L/R`, `左ひざ/右ひざ` | **必需** |
| 脚踝 | `Foot.L` / `Foot.R` | `Ankle.L/R`, `左足首/右足首` | 推荐（**启用 Foot IK 必需**） |
| 脚趾 | `Toe.L` / `Toe.R` | `ToeBase.L/R`, `Ball.L/R`, `左つま先/右つま先` | 推荐 |

**避坑提示**：
- 11 根核心骨（`Hips`、`Spine`、`Head`、`UpperArm`、`LowerArm`、`UpperLeg`、`LowerLeg`）必须全部匹配，否则 `motionSupport` 无法达到 `full`。
- **静态 Mesh 节点不要命名为 `Head` / `Spine` / `Hand`**（必须是真正的 Bone）。
- 骨骼链层级不要断开（例如 `LowerArm` 必须是 `UpperArm` 的子级，`Foot` 必须是 `LowerLeg` 的子级）。
- T-Pose 导出时，前臂/手指不要额外做奇怪的初始旋转扭曲，保持肘关节和指节自然对齐。

### 2.2 30 根手指骨骼（启用比耶/比心/猫爪/握拳等手势）

每只手挂在 `Hand.L` / `Hand.R` 下，5 根手指 × 3 节：

```text
Hand.L
├── Thumb.01.L  → Thumb.02.L  → Thumb.03.L
├── Index.01.L  → Index.02.L  → Index.03.L
├── Middle.01.L → Middle.02.L → Middle.03.L
├── Ring.01.L   → Ring.02.L   → Ring.03.L
└── Pinky.01.L  → Pinky.02.L  → Pinky.03.L
```

- `Little.01/02/03.L/R` 同样兼容。
- 导出时取消勾选 **Export Leaf Bones**，不要在指尖留多余的 `_end` 骨。
- 拇指根部朝斜前下方自然张开，四指尽量平直且掌心朝下（T-Pose）或朝内（A-Pose），这样运行时计算的握拳弯曲轴最准确。

---

## 3. 次级物理骨骼规范（头发 / 裙摆 / 尾巴 / 胡须 / 帽尾）

Terpsi 会为非 VRM GLB **自动识别并运行轻量 Verlet 弹簧物理**（以导出绑定姿态为中心产生惯性滞后与碰撞推开，不会静态塌陷）。

### 3.1 会自动启用物理的命名关键词

| 类别 | 推荐命名示例 | 物理效果与建议 |
| --- | --- | --- |
| **头发/鬓角/刘海** | `Hair.*`, `Bang.*`, `Fringe.*`, `Braid.*`, `Ponytail.*`, `Twin.*`, `Ahoge`, `Locks.*`, `Nape.*` | 柔和摆动，建议 2–5 节骨链 |
| **裙摆 / 大衣下摆** | `Skirt.00.01..03`, `Coat.01.01..02`, `Dress.*`, `Apron.*`, `Hem.*` | **挂在 `Hips` 下且朝下垂**，自动联动大腿防穿模与碰撞推开 |
| **尾巴 / 翅膀** | `Tail.01..N`, `Wing.*` | 灵活随动（如猫尾建议 6–14 节） |
| **兽耳（多节链）** | `Ear.01.L → Ear.02.L` | **必须至少 2 节父子链**才会启用物理；单节人耳 `Ear.L` / `Ear.R` 会被自动忽略保持固定 |
| **饰品 / 丝带 / 吊坠** | `Ribbon.*`, `Bow.*`, `Tie`, `Scarf`, `Cape`, `Cloak`, `Tassel`, `Bell`, `Pompom`, `HipStrap.*`, `Pendant`, `Charm` | 轻快小幅摆动 |
| **胡须 / 八字胡** | `Beard.*`, `Moustache.*`, `Whisker.*` | 小幅度柔和阻尼（防翻脸穿模） |
| **软帽尾（如圣诞帽）** | `Cap.01`（贴头固定）→ `Cap.02` → `Cap.03` → `Cap.04` → `Pompom` | `Cap.01` 自动固定不穿头，`Cap.02+` 与 `Pompom` 自然垂摆 |

### 3.2 物理命名避坑

- **会强制跳过物理的词**：`root`, `eye`, `lid`, `brow`, `lip`, `jaw`, `mouth`, `cheek`, `nose`, `tongue`, `teeth`, `thumb`, `pinky`, `finger`, `toe`, `ik`, `target`, `pole`, `socket`, `weapon`, `prop`, `twist`, `sleeve`, `cuff`, `collar` 等。
- **结构根骨/控制器不要混入 `Hair`/`Skirt` 词**（多条裙摆的汇总父骨建议命名带 `Root`，如 `SkirtRoot`）。
- **挂在手腕（`Hand.L/R`）下的骨骼**不会启用次级物理；袖口飘带建议挂在 `LowerArm.L/R` 下。
- **修身衣袖、裤腿、腰带扣、靴筒**：直接刷权重到对应主骨或作为主骨子骨（如 `Sleeve.L`、`Cuff.L`、`Trouser.L`、`Boot.Trim.L`），**不要命名为 `Cloth`/`Coat`** 以免被当成自由飘动布料。
- **删除无权重的末端骨（`_end`）**，节省计算并防止骨轴测量偏移。

---

## 4. 面部表情与口型（二选一，Morph 优先）

### 方案 A：形态键 / Blendshapes（最推荐，兼容最好）

Blender Shape Keys 会直接导出为 glTF Morph Targets。常用名称（忽略大小写和下划线）：

| 用途 | 推荐 Shape Key 名称 |
| --- | --- |
| 双眼眨眼 | `Blink` / `EyesClosed` |
| 单眼眨眼（Wink） | `BlinkLeft` / `EyeBlinkLeft`、`BlinkRight` / `EyeBlinkRight` |
| 微笑 | `Happy` / `Joy` / `Smile` |
| 惊讶 | `Surprised` / `Shock` / `JawOpen` |
| 语音口型（5 元音） | `aa`、`ih`、`ou`、`ee`、`oh`（也兼容 `viseme_aa` / `Fcl_MTH_A`） |

清理掉未使用的空 Shape Key（会增加 GLB 体积和每帧蒙皮开销）。

### 方案 B：骨骼驱动面部（适合无 Shape Keys 的模型）

所有面部骨骼放在 `Head` 下，导出姿态面向 `+Z`：
- **眼球**：`Eye.L`、`Eye.R`（自动视线跟随）
- **眼睑**：`Lid.Upper.L`、`Lid.Upper.R`、`Lid.Lower.L`、`Lid.Lower.R`
  - **枢轴位置必须放在眼球球心**（与 `Eye.L/R` 重合），运行时会绕角色 `+X` 轴平滑俯仰闭合
- **眉毛**：`Brow.Inner.L/R`、`Brow.Outer.L/R`（开心/惊讶上抬，思考微皱）
- **嘴角**：`Lip.Corner.L/R`（微笑上扬）
- **下巴**：`Jaw`（枢轴放在下颌关节处，说话/惊讶时绕 `+X` 轴轻微张口）

---

## 5. 蒙皮权重、服装防穿模与混元3D 后处理建议

混元3D 生成的网格常见「关节硬折」「腋下/胯部粘连」「贴图过大」问题，在 Blender 里建议做这 4 步：

1. **归一化 & 限制权重数量**：在 Weight Paint 执行 `Normalize All` + `Limit Total = 4`（glTF/WebGL 每顶点最多 4 根骨骼影响，超过会被截断导致跳动）。
2. **肩部/胯部权重柔化**：
   - 大臂与躯干交界处保留适当过渡（避免抬手时腋下塌陷或撕裂）。
   - 裙摆/大衣下摆的权重独立刷给 `Skirt.*` / `Coat.*`，**不要**混入 `UpperLeg` 权重，避免跟腿硬拉伸；交由运行时碰撞球与腿摆跟随推开。
3. **贴图与材质**：
   - 仅使用 **Principled BSDF**，贴图打包进文件（`File → External Data → Pack Resources`），**不引用外部路径**。
   - **压缩贴图尺寸**：脸部建议 `1024–2048 px`，身体/服饰/配件 `1024 px`（避免单张 4K 贴图把 GLB 撑到 200 MB+）。
   - 透明/双面发片或裙边注意避免大面积半透明叠加（运行时会对双面透明开启 `forceSinglePass`）。
4. **网格减面**：桌面伴侣尺寸下，整角色 **`30k – 120k` 三角面** 观感与流畅度最均衡。

---

## 6. 内嵌动画（可选）

如果希望角色自带专属舞蹈/动作：
- 每段动作存为独立的 **Action / NLA Track**（导出时会自动被 Terpsi 识别为「模型原厂」动作）。
- **限制**：最多读取 **`32` 段**，单段时长需 **`≥ 0.08s`**（动作库独立导入上限 `180s` / `192 MiB`）。
- 建议动画首尾尽量回到绑定姿态，便于播放结束平滑过渡回桌面待机/物理状态。
- 命名简洁（例如 `00_Street_Routine`、`01_Wave_Combo`），会直接显示在动作按钮上。
- 如果只是导出静态角色，导出时取消勾选 Animation，可显著减小体积。

---

## 7. Blender glTF 2.0 导出参数（推荐配置）

打开 `File → Export → glTF 2.0 (.glb/.gltf)`：

- **Format**：`glTF Binary (.glb)`（单文件自包含，**最大 `256 MB`**，建议控制在 `15–80 MB`）
- **Include**：✅ `Selected Objects`（仅选中角色 Mesh + Armature，排除灯光/相机/参考图/地板）
- **Transform**：✅ **`+Y Up`**
- **Data → Mesh**：✅ `Apply Modifiers`、`UVs`、`Normals`
- **Data → Material**：`Materials: Export`、`Images: Automatic`
- **Data → Shape Keys**：✅ `Shape Keys`（有表情形态键时开启；没有可关闭）
- **Data → Armature**：
  - ✅ `Only Deform Bones`（仅导出参与蒙皮的变形骨骼，去掉 IK/Pole/控制手柄）
  - ❌ `Export Leaf Bones`（关闭，避免导出多余 `_end` 骨）
- **Data → Skinning**：绑定姿态导出，**`Limit Bone Influences = 4`**
- **Animation**（有内嵌动画时才开）：
  - ✅ `Animation Mode: NLA Tracks` 或 `Actions`
  - ✅ `Always Sample Animations`（防止 Blender 约束/IK 导不出来）

---

## 8. 导出前快速自检清单

- [ ] 角色在 Blender 面向 `-Y`，双脚贴 `Z = 0`，`Apply All Transforms` 已执行
- [ ] `Hips / Spine / Chest / UpperChest / Neck / Head / Shoulder.L/R / UpperArm.L/R / LowerArm.L/R / Hand.L/R / UpperLeg.L/R / LowerLeg.L/R / Foot.L/R / Toe.L/R` 全部齐备且为蒙皮骨
- [ ] 30 根手指命名符合 `Thumb/Index/Middle/Ring/Pinky.01..03.L/R`
- [ ] 裙摆/大衣骨挂在 `Hips` 下且不含 `UpperLeg` 权重；多节兽耳用 `Ear.01/02.L/R`；软帽 `Cap.01` 贴头固定、`Cap.02+` 与 `Pompom` 可摆动
- [ ] 权重已执行 `Normalize All` + `Limit Total = 4`
- [ ] Shape Keys 干净无冗余，或骨骼版面部枢轴准确（眼睑/下巴）
- [ ] 贴图已打包（无外部引用）、尺寸控制在 `1024–2048 px`
- [ ] 导出 `.glb` 时开启 `+Y Up` + `Only Deform Bones`，关闭多余灯光/相机/地板，文件体积 `< 256 MB`
