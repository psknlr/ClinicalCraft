/**
 * UI strings of the hands-on operative field window (docs/HANDS_ON.md), merged into the zh-CN and en tables
 * (`zh-CN.ts`, `en.ts`) so that `tr()` type-checks their keys. The operation's own words — its steps, instruments
 * and findings — come from the content pack in both languages and are never translated here.
 */

export const OPERATIVE_ZH = {
  "operative.kicker": "OPERATIVE FIELD / 术野",
  "operative.title": "亲手操作",
  "operative.foot": "返回世界 ×",
  "operative.hud": "术野",
  "operative.hudTitle": "打开可亲手操作的术野",
  "operative.loading": "正在准备术野……",
  "operative.hint": "按住并拖动使用器械；完成一步后，系统按该步骤记录。",
  "operative.none": "此版本未包含可亲手操作的术野。",
  "operative.notSent": "未能提交，请在“查体”或“处理”中执行。",
  "operative.done": "本例各步骤均已完成。",
  "operative.failed": "术野无法打开：",
} as const;

export const OPERATIVE_EN: { [K in keyof typeof OPERATIVE_ZH]: string } = {
  "operative.kicker": "OPERATIVE FIELD / 术野",
  "operative.title": "Operate by hand",
  "operative.foot": "Back to the world ×",
  "operative.hud": "Field",
  "operative.hudTitle": "Open the operative field and work by hand",
  "operative.loading": "Preparing the operative field…",
  "operative.hint": "Press and drag to use the instrument. Each step you finish is recorded as that step.",
  "operative.none": "This build carries no hands-on operative field.",
  "operative.notSent": "That was not submitted; carry it out from Examine or Treat.",
  "operative.done": "Every step of this operation is done.",
  "operative.failed": "The operative field could not open:",
};
