# Terpsi · Blender モデル制作・エクスポートガイド

**言語：** [English](BLENDER_MODEL_GUIDE.md) | [简体中文](BLENDER_MODEL_GUIDE.zh-CN.md) | **日本語**

本ドキュメントは Terpsi の現行ランタイムコードに基づき整理されています（人型コアボーン、30本指ポーズ、セカンダリ揺れ物理、表情/リップシンク、Foot IK、内蔵アニメーション）。この仕様に沿って書き出した自己完結型 `.glb` は、内蔵キャラクターと同等の滑らかな動きとインタラクションに対応します。

---

## 1. 座標系・向き・スケール・バインドポーズ

| 項目 | 要件 | 補足 |
| --- | --- | --- |
| **正面方向** | Blender 上で **`-Y`** 向き（glTF `+Y Up` 出力後に **`+Z`** 向き） | 解剖学的な**左（`.L`）**は出力後 **`+X`** 側になり、Terpsi が自動で画面左右をミラー対応します |
| **原点位置** | 両足の靴底最下点を **`Z = 0`** に接地し、**`X = 0`** で中央揃え | 身長は自動で `1.62m` に正規化されますが、接地させることで `Foot IK` と影の位置が正確になります |
| **バインドポーズ** | **左右対称の Tポーズ / Aポーズ**（推奨：**Tポーズ** または **30°–45° の自然なAポーズ**） | 腕をまっすぐ伸ばし、脚を軽く開いて垂直に。肘の曲げ・猫背・腰の傾きは避けてください |
| **トランスフォーム適用** | 出力前に Mesh と Armature へ `Ctrl + A → All Transforms` を実行 | `Scale = (1, 1, 1)` を維持し、負スケールを残さない（Mirror モディファイアは事前適用） |
| **床・台座なし** | テスト用の床面や台座オブジェクトは削除 | ランタイムでも大きな平らな台座は非表示化を試みますが、含めない方が確実です |

---

## 2. ボーン構造と命名規則

Terpsi はボーン名の末尾数字（例：`_01`）や `Bip001`/`mixamorig` 接頭辞を除去し、小文字化して照合します。**VRM/Unity と互換性の高い Blender 標準 `.L` / `.R` 命名を推奨します。**

### 2.1 コア人型ボーン 22 本（すべてスキニング対象として `Skin` に含める）

```text
Hips
├── Spine
│   └── Chest
│       └── UpperChest               （任意、上半身の屈伸が自然になるため推奨）
│           ├── Neck
│           │   └── Head
│           ├── Shoulder.L / .R      （推奨：腕を上げた際の肩の食い込みを軽減）
│           │   └── UpperArm.L / .R
│           │       └── LowerArm.L / .R
│           │           └── Hand.L / .R
│           │               └── [指ボーン 30 本]
├── UpperLeg.L / .R
│   └── LowerLeg.L / .R
│       └── Foot.L / .R
│           └── Toe.L / .R
```

| 部位 | 推奨 Blender 名 | 互換エイリアス | 必須 |
| --- | --- | --- | --- |
| 腰 / 骨盤 | `Hips` | `Pelvis`, `Hip`, `LowerBack`, `センター` | **必須** |
| 背骨 | `Spine` | `Spine_01`, `Spine1`, `Torso`, `上半身` | **必須** |
| 胸 | `Chest` | `Spine_02`, `Spine2`, `Thorax`, `上半身2` | 推奨 |
| 上胸 | `UpperChest` | `Spine_03`, `Spine3`, `上半身3` | 推奨 |
| 首 | `Neck` | `Neck_01`, `首` | 推奨 |
| 頭 | `Head` | `頭` | **必須** |
| 鎖骨 / 肩 | `Shoulder.L` / `Shoulder.R` | `Clavicle.L/R`, `Collar.L/R`, `左肩/右肩` | 推奨 |
| 上腕 | `UpperArm.L` / `UpperArm.R` | `Arm.L/R`, `左腕/右腕` | **必須** |
| 前腕 | `LowerArm.L` / `LowerArm.R` | `ForeArm.L/R`, `Elbow.L/R`, `左ひじ/右ひじ` | **必須** |
| 手首 | `Hand.L` / `Hand.R` | `Wrist.L/R`, `左手首/右手首` | **必須** |
| 太もも | `UpperLeg.L` / `UpperLeg.R` | `Thigh.L/R`, `UpLeg.L/R`, `左足/右足` | **必須**（欠落すると `partial` に低下し Foot IK 無効） |
| すね | `LowerLeg.L` / `LowerLeg.R` | `Calf.L/R`, `Shin.L/R`, `Knee.L/R`, `左ひざ/右ひざ` | **必須** |
| 足首 | `Foot.L` / `Foot.R` | `Ankle.L/R`, `左足首/右足首` | 推奨（**Foot IK 有効化に必須**） |
| つま先 | `Toe.L` / `Toe.R` | `ToeBase.L/R`, `Ball.L/R`, `左つま先/右つま先` | 推奨 |

**注意点：**
- コア 11 本（`Hips`、`Spine`、`Head`、`UpperArm`、`LowerArm`、`UpperLeg`、`LowerLeg`）がすべて一致しないと `motionSupport: "full"` になりません。
- **静的 Mesh ノードに `Head` / `Spine` / `Hand` と命名しない**（必ず Bone として存在させる）。
- ボーンの親子関係を途切れさせない（`LowerArm` は `UpperArm` の子、`Foot` は `LowerLeg` の子）。
- Tポーズ出力時、前腕や指に不要な初期ロールねじりを入れないでください。

### 2.2 指ボーン 30 本（ピース・ハート・猫手・グー・手振りなど）

各 `Hand.L` / `Hand.R` の配下に 5 本 × 3 関節：

```text
Hand.L
├── Thumb.01.L  → Thumb.02.L  → Thumb.03.L
├── Index.01.L  → Index.02.L  → Index.03.L
├── Middle.01.L → Middle.02.L → Middle.03.L
├── Ring.01.L   → Ring.02.L   → Ring.03.L
└── Pinky.01.L  → Pinky.02.L  → Pinky.03.L
```

- `Little.01/02/03.L/R` にも対応しています。
- 出力時は **Export Leaf Bones** をオフにし、指先に余計な `_end` ボーンを残さないでください。
- 親指はやや前下方に開き、4本指はまっすぐ・手のひらは下向き（Tポーズ）または内向き（Aポーズ）にすると、握り軸の計算が正確になります。

---

## 3. セカンダリ揺れ物理ボーン（髪・スカート・尻尾・髭・帽子）

非 VRM の GLB に対して、Terpsi は**軽量 Verlet スプリング物理を自動検出・実行**します（バインドポーズを基準に慣性遅れと体/脚コライダーの押し出しを行い、重力で潰れません）。

### 3.1 自動検出されるキーワード

| カテゴリ | 推奨命名例 | 挙動・アドバイス |
| --- | --- | --- |
| **髪・前髪・横髪** | `Hair.*`, `Bang.*`, `Fringe.*`, `Braid.*`, `Ponytail.*`, `Twin.*`, `Ahoge`, `Locks.*`, `Nape.*` | 柔らかな揺れ。2–5 関節推奨 |
| **スカート / コート裾** | `Skirt.00.01..03`, `Coat.01.01..02`, `Dress.*`, `Apron.*`, `Hem.*` | **`Hips` 配下で下向き**に配置。太もものスイング連動と押し出しが効きます |
| **尻尾 / 羽** | `Tail.01..N`, `Wing.*` | しなやかな追従（猫尻尾は 6–14 関節推奨） |
| **ケモ耳（多関節）** | `Ear.01.L → Ear.02.L` | **2 関節以上の親子チェーン必須**。単関節の人耳 `Ear.L` / `Ear.R` は自動除外され固定されます |
| **リボン / 装飾 / 紐** | `Ribbon.*`, `Bow.*`, `Tie`, `Scarf`, `Cape`, `Cloak`, `Tassel`, `Bell`, `Pompom`, `HipStrap.*`, `Pendant`, `Charm` | 軽やかな小幅スイング |
| **髭・口髭** | `Beard.*`, `Moustache.*`, `Whisker.*` | 控えめな減衰（顔へのめり込み・反転防止） |
| **柔らかい帽子の先** | `Cap.01`（頭部に固定）→ `Cap.02` → `Cap.03` → `Cap.04` → `Pompom` | `Cap.01` は固定され、`Cap.02+` と `Pompom` のみ自然に揺れます |

### 3.2 命名の落とし穴

- **物理から強制除外される語句**：`root`, `eye`, `lid`, `brow`, `lip`, `jaw`, `mouth`, `cheek`, `nose`, `tongue`, `teeth`, `thumb`, `pinky`, `finger`, `toe`, `ik`, `target`, `pole`, `socket`, `weapon`, `prop`, `twist`, `sleeve`, `cuff`, `collar`。
- 複数スカートのまとめ親ボーンには `Root` を含めてください（例：`SkirtRoot`）。
- `Hand.L/R` 配下のボーンには物理が適用されません。袖リボンは `LowerArm.L/R` 配下に配置してください。
- タイトな袖・ズボン・バックル・ブーツの縁は主ボーンの子（例：`Sleeve.L`, `Cuff.L`, `Trouser.L`, `Boot.Trim.L`）とし、**`Cloth` / `Coat` と命名しないでください**。
- ウェイトのない `_end` 末端ボーンは削除してください。

---

## 4. 表情とリップシンク（シェイプキー推奨）

### 方式 A：シェイプキー / Blendshapes（推奨）

Blender の Shape Keys はそのまま glTF Morph Targets として書き出されます（大文字小文字・記号は無視）：

| 用途 | 推奨シェイプキー名 |
| --- | --- |
| 両目まばたき | `Blink` / `EyesClosed` |
| 片目ウインク | `BlinkLeft` / `EyeBlinkLeft`, `BlinkRight` / `EyeBlinkRight` |
| 笑顔 | `Happy` / `Joy` / `Smile` |
| 驚き | `Surprised` / `Shock` / `JawOpen` |
| リップシンク（5母音） | `aa`, `ih`, `ou`, `ee`, `oh`（`viseme_aa` / `Fcl_MTH_A` にも対応） |

未使用の空シェイプキーは削除し、ファイルサイズとスキニング負荷を削減してください。

### 方式 B：ボーン駆動の顔（シェイプキーなしモデル向け）

すべて `Head` 配下に配置し、出力後に `+Z` を向く状態：
- **眼球**：`Eye.L`, `Eye.R`（視線追従）
- **まぶた**：`Lid.Upper.L`, `Lid.Upper.R`, `Lid.Lower.L`, `Lid.Lower.R`
  - **ピボットは必ず眼球中心**（`Eye.L/R` と同位置）。キャラの `+X` 軸回りに回転して自然に開閉します
- **眉**：`Brow.Inner.L/R`, `Brow.Outer.L/R`（喜び・驚きで上昇、考え中でわずかに下降）
- **口角**：`Lip.Corner.L/R`（笑顔で軽く上昇）
- **顎**：`Jaw`（ピボットは顎関節。発話・驚き時に `+X` 軸回りにわずかに開口）

---

## 5. ウェイト・貫通対策・Hunyuan3D 後処理

Hunyuan3D 生成モデルに多い「関節の硬い折れ」「脇・股の引き伸ばし」「巨大テクスチャ」は以下の 4 手順で整えてください：

1. **正規化と影響数制限**：Weight Paint で `Normalize All` ＋ `Limit Total = 4`（glTF/WebGL は 1 頂点あたり最大 4 ボーン）。
2. **肩・腰のウェイト調整**：
   - 上腕と胴体の境界を滑らかにぼかし、腕上げ時の脇の凹みを防止。
   - スカートやコート裾は `Skirt.*` / `Coat.*` に独立させ、**`UpperLeg` のウェイトを混ぜない**こと（コライダーと脚スイング連動に任せる）。
3. **マテリアル・テクスチャ**：
   - **Principled BSDF** を使用し、画像をパック（`File → External Data → Pack Resources`）。**外部ファイル参照は禁止**。
   - テクスチャサイズは顔 **`1024–2048 px`**、体・衣装・小物 **`1024 px`** 推奨（4K 画像による 200MB 超えを防止）。
   - 両面半透明メッシュの過剰な重ね合わせを避けてください。
4. **ポリゴン数目安**：デスクトップ用途では全体 **`30k – 120k` 三角ポリゴン** が画質と軽さの最適バランスです。

---

## 6. 内蔵アニメーション（任意）

モデルに専用ダンス・アクションを含める場合：
- 各アクションを独立した **Action / NLA Track** として保存（Terpsi 側で自動認識されます）。
- **制限**：最大 **`32` クリップ**、1 クリップ **`≥ 0.08 秒`**（モーションライブラリ単体インポートは `180 秒` / `192 MiB` まで）。
- 先頭・末尾はバインドポーズ付近に戻すと、再生終了後に待機・揺れ物理へ滑らかに戻ります。
- クリップ名は簡潔に（例：`00_Street_Routine`, `01_Wave_Combo`）。
- 静止モデルのみの場合は Animation の出力をオフにして軽量化してください。

---

## 7. Blender glTF 2.0 出力設定（推奨）

`File → Export → glTF 2.0 (.glb/.gltf)`：

- **Format**：`glTF Binary (.glb)`（単一自己完結ファイル、**最大 `256 MB`**、推奨 `15–80 MB`）
- **Include**：✅ `Selected Objects`（Mesh と Armature のみ。ライト・カメラ・床・参照画像を除外）
- **Transform**：✅ **`+Y Up`**
- **Data → Mesh**：✅ `Apply Modifiers`, `UVs`, `Normals`
- **Data → Material**：`Materials: Export`, `Images: Automatic`
- **Data → Shape Keys**：✅ `Shape Keys`（表情シェイプキーがある場合のみ有効）
- **Data → Armature**：
  - ✅ `Only Deform Bones`（IK・ポール・制御ボーンを除外）
  - ❌ `Export Leaf Bones`（余分な `_end` ボーンを作らない）
- **Data → Skinning**：バインドポーズで出力、**`Limit Bone Influences = 4`**
- **Animation**（内蔵モーションを含める場合のみ）：
  - ✅ `Animation Mode: NLA Tracks` または `Actions`
  - ✅ `Always Sample Animations`（Blender のコンストレイント/IK を確実にベイク）

---

## 8. 出力前チェックリスト

- [ ] Blender 上で `-Y` 向き、足元 `Z = 0`、`Apply All Transforms` 済み
- [ ] コアボーン（`Hips / Spine / Chest / UpperChest / Neck / Head / Shoulder.L/R / UpperArm.L/R / LowerArm.L/R / Hand.L/R / UpperLeg.L/R / LowerLeg.L/R / Foot.L/R / Toe.L/R`）がすべてスキニング済み
- [ ] 30 本の指が `Thumb/Index/Middle/Ring/Pinky.01..03.L/R` で命名済み
- [ ] スカート/コートは `Hips` 配下で `UpperLeg` ウェイトなし。ケモ耳は多関節（`Ear.01/02.L/R`）。帽子は `Cap.01` 固定、`Cap.02+` / `Pompom` 可動
- [ ] `Normalize All` ＋ `Limit Total = 4` 済み
- [ ] シェイプキー整理済み、またはボーン顔のピボット（まぶた・顎）が正確
- [ ] テクスチャはすべてパック済み・`1024–2048 px` に最適化済み
- [ ] `.glb` を `+Y Up` / `Only Deform Bones` で出力（不要オブジェクト除外・`256 MB` 未満）
