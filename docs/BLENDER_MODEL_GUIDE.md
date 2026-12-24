# Terpsi · Blender Model Authoring & Export Guide

**Language:** **English** | [简体中文](BLENDER_MODEL_GUIDE.zh-CN.md) | [日本語](BLENDER_MODEL_GUIDE.ja.md)

This guide is derived directly from Terpsi's runtime code (covering core humanoid rigging, 30-finger poses, secondary spring physics, facial expressions/lip-sync, Foot IK, and embedded animations). Self-contained `.glb` files exported following these rules match the responsiveness and fluidity of Terpsi's built-in avatars.

---

## 1. Coordinates, Orientation, Scale & Rest Pose

| Item | Requirement | Notes |
| --- | --- | --- |
| **Forward direction** | Face **`-Y`** in Blender (faces **`+Z`** after glTF `+Y Up` export) | Anatomical **left (`.L`)** sits on **`+X`** after export; Terpsi mirrors screen sides automatically |
| **Origin** | Lowest sole point on **`Z = 0`**, centered on **`X = 0`** | Runtime normalizes height to `1.62m`, but floor-aligned feet keep `Foot IK` and shadows accurate |
| **Rest pose** | **Symmetric T-Pose or A-Pose** (recommended: **T-Pose** or **30°–45° relaxed A-Pose**) | Straight arms, slightly parted vertical legs; avoid bent elbows, hunched chest, or tilted hips |
| **Zero transforms** | Run `Ctrl + A → All Transforms` on Mesh and Armature before export | Keep `Scale = (1, 1, 1)` with no negative scale (apply Mirror modifiers beforehand) |
| **No floor/base mesh** | Delete test ground planes or display bases | Runtime tries to hide large flat bases, but exporting cleanly is safer |

---

## 2. Skeleton Hierarchy & Naming

Terpsi strips trailing numeric suffixes (e.g. `_01`) and `Bip001`/`mixamorig` prefixes, then lowercases names before matching. **Standard Blender `.L` / `.R` naming (matching VRM/Unity) is recommended.**

### 2.1 22 Core Humanoid Bones (Must Be Skinned Bones Inside `Skin`)

```text
Hips
├── Spine
│   └── Chest
│       └── UpperChest               (Optional, strongly recommended for natural torso bend)
│           ├── Neck
│           │   └── Head
│           ├── Shoulder.L / .R      (Recommended; auto-shrugs to prevent sleeve clipping)
│           │   └── UpperArm.L / .R
│           │       └── LowerArm.L / .R
│           │           └── Hand.L / .R
│           │               └── [30 finger bones]
├── UpperLeg.L / .R
│   └── LowerLeg.L / .R
│       └── Foot.L / .R
│           └── Toe.L / .R
```

| Slot | Recommended Blender Name | Accepted Aliases | Required |
| --- | --- | --- | --- |
| Hips / Pelvis | `Hips` | `Pelvis`, `Hip`, `LowerBack`, `センター` | **Yes** |
| Spine | `Spine` | `Spine_01`, `Spine1`, `Torso`, `上半身` | **Yes** |
| Chest | `Chest` | `Spine_02`, `Spine2`, `Thorax`, `上半身2` | Recommended |
| Upper Chest | `UpperChest` | `Spine_03`, `Spine3`, `上半身3` | Recommended |
| Neck | `Neck` | `Neck_01`, `首` | Recommended |
| Head | `Head` | `頭` | **Yes** |
| Clavicle / Shoulder | `Shoulder.L` / `Shoulder.R` | `Clavicle.L/R`, `Collar.L/R`, `左肩/右肩` | Recommended |
| Upper Arm | `UpperArm.L` / `UpperArm.R` | `Arm.L/R`, `左腕/右腕` | **Yes** |
| Lower Arm / Forearm | `LowerArm.L` / `LowerArm.R` | `ForeArm.L/R`, `Elbow.L/R`, `左ひじ/右ひじ` | **Yes** |
| Hand / Wrist | `Hand.L` / `Hand.R` | `Wrist.L/R`, `左手首/右手首` | **Yes** |
| Upper Leg / Thigh | `UpperLeg.L` / `UpperLeg.R` | `Thigh.L/R`, `UpLeg.L/R`, `左足/右足` | **Yes** (missing drops to `partial` & disables Foot IK) |
| Lower Leg / Calf | `LowerLeg.L` / `LowerLeg.R` | `Calf.L/R`, `Shin.L/R`, `Knee.L/R`, `左ひざ/右ひざ` | **Yes** |
| Foot / Ankle | `Foot.L` / `Foot.R` | `Ankle.L/R`, `左足首/右足首` | Recommended (**required for Foot IK**) |
| Toes | `Toe.L` / `Toe.R` | `ToeBase.L/R`, `Ball.L/R`, `左つま先/右つま先` | Recommended |

**Common pitfalls:**
- All 11 core bones (`Hips`, `Spine`, `Head`, `UpperArm`, `LowerArm`, `UpperLeg`, `LowerLeg`) must match for `motionSupport: "full"`.
- **Do not name static Mesh nodes `Head`, `Spine`, or `Hand`** (core targets must be skin joints).
- Keep chains unbroken (`LowerArm` parented to `UpperArm`, `Foot` parented to `LowerLeg`, etc.).
- Avoid arbitrary initial roll twists on forearms/fingers in T-Pose.

### 2.2 30 Finger Bones (Peace, Heart, Cat Paw, Fist & Wave Poses)

Parent 5 fingers × 3 segments under `Hand.L` / `Hand.R`:

```text
Hand.L
├── Thumb.01.L  → Thumb.02.L  → Thumb.03.L
├── Index.01.L  → Index.02.L  → Index.03.L
├── Middle.01.L → Middle.02.L → Middle.03.L
├── Ring.01.L   → Ring.02.L   → Ring.03.L
└── Pinky.01.L  → Pinky.02.L  → Pinky.03.L
```

- `Little.01/02/03.L/R` is also supported.
- Disable **Export Leaf Bones** during export so no extra `_end` tips are written.
- Keep thumbs slightly angled forward/downward and the four fingers straight with palms facing down (T-Pose) or inward (A-Pose) for accurate curl axes.

---

## 3. Secondary Spring Physics (Hair, Skirts, Tails, Beards & Hats)

For non-VRM GLBs, Terpsi **automatically detects secondary chains and runs lightweight Verlet spring physics** centered on the authored rest pose (inertial lag + body/leg collision push-out, zero static gravity collapse).

### 3.1 Auto-Detected Keywords

| Category | Recommended Naming | Behavior & Tips |
| --- | --- | --- |
| **Hair / Bangs / Locks** | `Hair.*`, `Bang.*`, `Fringe.*`, `Braid.*`, `Ponytail.*`, `Twin.*`, `Ahoge`, `Locks.*`, `Nape.*` | Soft sway; 2–5 segments recommended |
| **Skirts / Coat Tails** | `Skirt.00.01..03`, `Coat.01.01..02`, `Dress.*`, `Apron.*`, `Hem.*` | **Parent under `Hips`, hanging downward**; tracks thigh swing & collision push-out |
| **Tails / Wings** | `Tail.01..N`, `Wing.*` | Responsive sway (6–14 segments for cat tails) |
| **Animal Ears (multi-segment)** | `Ear.01.L → Ear.02.L` | **Must have at least 2 parent-child segments**; single-bone human ears (`Ear.L`/`Ear.R`) are automatically ignored |
| **Ribbons / Charms / Straps** | `Ribbon.*`, `Bow.*`, `Tie`, `Scarf`, `Cape`, `Cloak`, `Tassel`, `Bell`, `Pompom`, `HipStrap.*`, `Pendant`, `Charm` | Lively light swing |
| **Beards / Moustaches** | `Beard.*`, `Moustache.*`, `Whisker.*` | Subtle damped sway (prevents face flip/clipping) |
| **Floppy Hat Tails** | `Cap.01` (fixed to head) → `Cap.02` → `Cap.03` → `Cap.04` → `Pompom` | `Cap.01` stays rigid; `Cap.02+` and `Pompom` sway naturally |

### 3.2 Spring Physics Pitfalls

- **Always excluded keywords:** `root`, `eye`, `lid`, `brow`, `lip`, `jaw`, `mouth`, `cheek`, `nose`, `tongue`, `teeth`, `thumb`, `pinky`, `finger`, `toe`, `ik`, `target`, `pole`, `socket`, `weapon`, `prop`, `twist`, `sleeve`, `cuff`, `collar`.
- Do not put `Hair` or `Skirt` in structural hub names without `Root` (name shared skirt parents `SkirtRoot`).
- Bones parented under `Hand.L/R` skip spring physics; attach sleeve ribbons under `LowerArm.L/R`.
- Fitted sleeves, trousers, belt buckles, and boot cuffs should be weighted to main limb bones (e.g. `Sleeve.L`, `Cuff.L`, `Trouser.L`, `Boot.Trim.L`) — **do not name them `Cloth` or `Coat`**.
- Remove unweighted `_end` tip bones.

---

## 4. Facial Expressions & Lip-Sync (Morphs Preferred)

### Option A: Shape Keys / Blendshapes (Recommended)

Blender Shape Keys export directly as glTF Morph Targets (case/punctuation-insensitive matching):

| Purpose | Recommended Shape Key Names |
| --- | --- |
| Both eyes blink | `Blink` / `EyesClosed` |
| Single-eye wink | `BlinkLeft` / `EyeBlinkLeft`, `BlinkRight` / `EyeBlinkRight` |
| Smile | `Happy` / `Joy` / `Smile` |
| Surprised | `Surprised` / `Shock` / `JawOpen` |
| Speech visemes (5 vowels) | `aa`, `ih`, `ou`, `ee`, `oh` (also supports `viseme_aa` / `Fcl_MTH_A`) |

Strip unused empty Shape Keys to reduce file size and skinning cost.

### Option B: Bone-Driven Face (For Models Without Shape Keys)

Parent facial bones under `Head`, facing `+Z` after export:
- **Eyes:** `Eye.L`, `Eye.R` (cursor gaze tracking)
- **Eyelids:** `Lid.Upper.L`, `Lid.Upper.R`, `Lid.Lower.L`, `Lid.Lower.R`
  - **Place pivots at the eyeball center** (co-located with `Eye.L/R`); lids pivot around character `+X` to blink/wink cleanly
- **Brows:** `Brow.Inner.L/R`, `Brow.Outer.L/R` (lift when excited/surprised, lower slightly when thinking)
- **Mouth corners:** `Lip.Corner.L/R` (lift gently on smile)
- **Jaw:** `Jaw` (place pivot at the jaw hinge; pitches slightly around `+X` for speech/surprise)

---

## 5. Skinning, Anti-Clipping & Hunyuan3D Cleanup

Common Hunyuan3D + Blender issues (hard creases, armpit/crotch stretching, oversized textures) can be fixed in 4 steps:

1. **Normalize & cap influences:** In Weight Paint run `Normalize All` + `Limit Total = 4` (glTF/WebGL caps vertex weights at 4 bones).
2. **Soften shoulder/hip transitions:**
   - Blend upper arm weights smoothly into the torso to avoid armpit collapse when raising arms.
   - Weight skirts/coat tails strictly to `Skirt.*` / `Coat.*` — **never mix `UpperLeg` weights** onto hanging panels; let runtime colliders and thigh deflection handle clearance.
3. **Materials & textures:**
   - Use **Principled BSDF** and pack all textures (`File → External Data → Pack Resources`) — **no external file references**.
   - Resize textures: **`1024–2048 px`** for face, **`1024 px`** for body/outfit/props (avoid 4K maps inflating GLBs past 200 MB).
   - Avoid excessive stacked double-sided transparent layers.
4. **Polygon budget:** **`30k – 120k` triangles** is the sweet spot for desktop companion quality and performance.

---

## 6. Embedded Animations (Optional)

If you want built-in character showcase clips:
- Store each animation as a separate **Action / NLA Track** (automatically listed under Embedded clips in Terpsi).
- **Limits:** Up to **`32` clips** per model, duration **`>= 0.08s`** each (standalone motion library imports support up to `180s` / `192 MiB`).
- Start and end clips near the rest pose for clean blending back to desktop idle/physics.
- Keep clip names concise (e.g. `00_Street_Routine`, `01_Wave_Combo`).
- Disable Animation export for static-only characters to save file size.

---

## 7. Blender glTF 2.0 Export Settings

`File → Export → glTF 2.0 (.glb/.gltf)`:

- **Format:** `glTF Binary (.glb)` (single self-contained file, **max `256 MB`**, recommended `15–80 MB`)
- **Include:** ✅ `Selected Objects` (Mesh + Armature only; exclude lights, cameras, references, floor)
- **Transform:** ✅ **`+Y Up`**
- **Data → Mesh:** ✅ `Apply Modifiers`, `UVs`, `Normals`
- **Data → Material:** `Materials: Export`, `Images: Automatic`
- **Data → Shape Keys:** ✅ `Shape Keys` (enable when facial morphs exist)
- **Data → Armature:**
  - ✅ `Only Deform Bones` (omit IK, pole targets, and control handles)
  - ❌ `Export Leaf Bones` (avoid extra `_end` bones)
- **Data → Skinning:** Export from rest pose, **`Limit Bone Influences = 4`**
- **Animation** (only when including clips):
  - ✅ `Animation Mode: NLA Tracks` or `Actions`
  - ✅ `Always Sample Animations` (bakes Blender constraints/IK cleanly)

---

## 8. Pre-Export Checklist

- [ ] Faces `-Y` in Blender, feet on `Z = 0`, `Apply All Transforms` done
- [ ] All core bones present and skinned (`Hips / Spine / Chest / UpperChest / Neck / Head / Shoulder.L/R / UpperArm.L/R / LowerArm.L/R / Hand.L/R / UpperLeg.L/R / LowerLeg.L/R / Foot.L/R / Toe.L/R`)
- [ ] 30 fingers named `Thumb/Index/Middle/Ring/Pinky.01..03.L/R`
- [ ] Skirts/coats under `Hips` without `UpperLeg` weights; animal ears multi-segment (`Ear.01/02.L/R`); floppy hat `Cap.01` fixed and `Cap.02+` / `Pompom` free
- [ ] Weights normalized (`Normalize All` + `Limit Total = 4`)
- [ ] Clean Shape Keys, or accurate bone-face pivots (eyelids/jaw)
- [ ] All textures packed (self-contained) and resized to `1024–2048 px`
- [ ] Exported as `.glb` with `+Y Up`, `Only Deform Bones`, no extra lights/cameras/floor, size `< 256 MB`
