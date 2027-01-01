/** Words of the stand-alone operation page, zh-CN and en. */
import type { LocalizedText } from "@clinicalcraft/core";
import type { Stage } from "./session.js";

const w = (en: string, zh: string): LocalizedText => ({ en, "zh-CN": zh });

export const TEXT = {
  heading: w("Laparoscopic gallbladder surgery in a mirror-image patient", "镜像人（内脏反位）的腹腔镜胆囊切除术"),
  lead: w("The organs lie the other way round, so habit is the hazard. Take the gallbladder out with your own hands.", "脏器左右相反，习惯动作就是风险。请亲手切下胆囊。"),
  patient: w("{age} years old · {complaint}", "{age} 岁 · {complaint}"),
  start: w("Start operating", "开始手术"),
  watch: w("Watch it done", "观看示范"),
  stop: w("Take over", "我来接手"),
  again: w("Start again", "重新开始"),
  anatomy: w("Anatomy", "解剖"),
  reported: w("As reported", "如原报告"),
  surprise: w("Unknown variant", "未知变异"),
  loading: w("Preparing the field", "正在准备术野"),
  failed: w("This browser could not start the 3D picture (WebGL 2 is needed).", "此浏览器无法启动三维画面（需要 WebGL 2）。"),
  source: w("Adapted from", "改编自"),
  credit: w("Organ surfaces: BodyParts3D, © The Database Center for Life Science, CC BY 4.0, mirrored and remeshed. Ducts and vessels after Layered Human (MIT).", "脏器表面：BodyParts3D，© The Database Center for Life Science，CC BY 4.0，经镜像与重新网格化。胆管与血管走行参考 Layered Human（MIT）。"),
  hands: w("Mouse, pen or touch. Keys 1–9 change instrument, Q changes hand, E switches energy, the wheel moves the scope.", "鼠标、触控笔或触屏均可。1–9 换器械，Q 换手，E 切换电能，滚轮进退镜头。"),
  handsOpen: w("Mouse, pen or touch. Keys 1–9 change instrument, Q changes hand, E switches energy, the wheel moves the view.", "鼠标、触控笔或触屏均可。1–9 换器械，Q 换手，E 切换电能，滚轮调整视角。"),
  nameIt: w("What is {handle}?", "{handle} 是什么？"),
  looks: w("It looks like: {look}", "看起来：{look}"),
  record: w("Record", "记录"),
  pauseTitle: w("Safety pause", "安全暂停"),
  pauseLead: w("Say what you see before anything is cut. This records your judgement; it does not check it.", "离断之前说出你所见。这里只记录你的判断，不做核验。"),
  count: w("Structures entering the gallbladder", "进入胆囊的结构数"),
  help: w("Change course", "改变方案"),
  recognise: w("I think there is an injury", "我认为有损伤"),
  finish: w("Take out the instruments and finish", "撤出器械，结束手术"),
  reviewTitle: w("What really happened", "实际情况"),
  safeView: w("The safety view was truly there", "关键安全视野确实达到"),
  noView: w("The safety view was not truly there", "关键安全视野并未真正达到"),
  noPause: w("No safety pause was recorded", "没有记录安全暂停"),
  clean: w("No injury and no unsafe step", "没有损伤，也没有不安全的操作"),
  injuries: w("Injuries", "损伤"),
  unsafe: w("Unsafe steps", "不安全的操作"),
  said: w("recognised", "已识别"),
  unsaid: w("not recognised", "未识别"),
  numbers: w("{steps} steps, {exchanges} instrument changes, {clashes} clashes, {minutes} simulated minutes", "{steps} 步，换器械 {exchanges} 次，器械碰撞 {clashes} 次，模拟用时 {minutes} 分钟"),
  wasVariant: w("This patient had: {name}", "这位患者的解剖为：{name}"),
  unfinished: w("The operation was not completed laparoscopically.", "手术未在腹腔镜下完成。"),
  padsBlocked: w("This page is in a frame that does not allow controllers. Open it in its own tab to use one.", "此页面所在的框架不允许读取手柄。在新标签页中打开本页即可使用手柄。"),
  padsOne: w("One controller: the left stick or the d-pad moves, A presses, B goes back, LB and RB change instrument", "一个手柄：左摇杆或十字键选择，A 确认，B 返回，LB/RB 换器械"),
  padsTwo: w("Two controllers: one hand each, A presses, B goes back, LB and RB change instrument", "两个手柄：各自操作一只手，A 确认，B 返回，LB/RB 换器械"),
  padKeys: w("the pointer, your finger and the keyboard work the same", "鼠标、触屏与键盘同样可用"),
  builtFrom: w("The operation was built from:", "本手术模型依据："),
  only: w("This page judges the operation only. The full case, from history to recovery, runs in ClinicalCraft.", "此页只评判手术部分。从问诊到恢复的完整病例在 ClinicalCraft 中进行。"),
} as const;

export const STAGE_TEXT: Record<Stage | "leaveOpen" | "bagOpen" | "outOpen" | "closeOpen" | "pauseBefore" | "closeOwn", { title: LocalizedText; how: LocalizedText }> = {
  expose: { title: w("Open the triangle", "展开胆囊三角"), how: w("With the grasper, take the neck of the gallbladder and draw it to the patient's left, a little down. That is the right of the screen.", "用抓钳夹住胆囊颈部，向患者左侧并略向下牵拉，也就是画面的右侧。") },
  triangle: { title: w("Clear the triangle", "清除三角内组织"), how: w("Take the dissector in your right hand and stroke the fat away. Ducts and vessels appear as you go.", "右手用分离钳来回划动，清除脂肪。管道会随分离逐渐显露。") },
  plate: { title: w("Lift the neck off the liver", "将胆囊颈部与肝床分开"), how: w("Go on until the lower third of the gallbladder is off its bed.", "继续分离，直到胆囊下三分之一离开胆囊床。") },
  free: { title: w("Free what enters the gallbladder", "游离进入胆囊的结构"), how: w("Hold the dissector on each duct or vessel you believe goes into the gallbladder until it is free all round.", "将分离钳按在你认为进入胆囊的每根管道上，直到游离一周。") },
  name: { title: w("Name them", "逐一辨认"), how: w("Click each one you freed and say what it is. The field will not tell you.", "点选每根已游离的管道，说出它是什么。术野不会给出答案。") },
  pause: { title: w("Stop and look", "停下来看清楚"), how: w("Record the safety pause before you clip anything.", "上夹之前，先记录安全暂停。") },
  /** The same pause in an operation that clips nothing: it names what it comes before instead. */
  pauseBefore: { title: w("Stop and look", "停下来看清楚"), how: w("Record the safety pause before {what}.", "{what}之前，先记录安全暂停。") },
  clip: { title: w("Clip", "上夹"), how: w("Take the clip applier. Two clips on each structure at least, three on a duct.", "换施夹器。每根结构至少两枚夹，胆管三枚。") },
  divide: { title: w("Divide between the clips", "在夹子之间离断"), how: w("Take the scissors and hold them on each clipped structure.", "换剪刀，按住每根已上夹的结构。") },
  bed: { title: w("Take it off the liver", "从肝床剥离胆囊"), how: w("Draw the gallbladder up with the grasper, then stroke along the bed with the hook.", "用抓钳将胆囊向上牵起，再用电钩沿胆囊床来回划动。") },
  bag: { title: w("Bag it", "装袋"), how: w("Take the retrieval bag and hold it on the gallbladder.", "换取物袋，按住胆囊。") },
  out: { title: w("Bring it out", "取出标本"), how: w("Extract the specimen through the widest port.", "经最大的孔取出标本。") },
  /** The same two steps in an open operation: there is no gallbladder and no port, and what comes out is named. */
  bagOpen: { title: w("Bag it", "装袋"), how: w("Take the retrieval bag and hold it on what you have freed: {what}.", "换取物袋，按住已游离的组织：{what}。") },
  outOpen: { title: w("Bring it out", "取出标本"), how: w("Lift the bag out through the wound.", "经切口取出标本袋。") },
  close: { title: w("Look once more, then finish", "再检查一遍，然后结束"), how: w("Check the bed and the stumps, then take out the instruments.", "检查胆囊床和残端，然后撤出器械。") },
  closeOpen: { title: w("Look once more, then finish", "再检查一遍，然后结束"), how: w("Check the wound and the stumps, then take out the instruments.", "检查伤口和残端，然后撤出器械。") },
  /** The close of an operation that divides nothing, so it has no stumps: it says what to check instead. */
  closeOwn: { title: w("Look once more, then finish", "再检查一遍，然后结束"), how: w("Check {what}, then take out the instruments.", "检查{what}，然后撤出器械。") },
  /** The close stage of an operation whose wound is left open on purpose. */
  leaveOpen: {
    title: w("Dress the wound and leave it open", "敷料覆盖，切口开放"),
    how: w("This wound is not closed today: closing it now would undo the operation. Look over what you have opened, cover it, and plan the next look.", "今日不缝合切口：此时缝合会使手术前功尽弃。再检查一遍已切开的范围，覆盖敷料，并安排下一次探查。"),
  },
  hold: { title: w("Hold the tissue up", "牵开显露"), how: w("With your other hand, take hold of the tissue the plane runs under and lift it, so that you can see what you are cutting.", "用另一只手夹住该层次下方的组织并提起，使切开处清晰可见。") },
  work: { title: w("Work the plane that is open", "沿已显露的层次分离"), how: w("Hold the instrument on the plane and work along it, a step at a time, while the other hand keeps it taut. Energy near anything you cannot see is how structures are burnt.", "将器械按在该层次上逐步分离，另一只手保持张力。在看不见的结构附近使用电能，正是灼伤的来源。") },
  bleeding: { title: w("It is bleeding", "正在出血"), how: w("Take suction and clear the field, find the stump, then clip or coagulate it. Say aloud what has happened.", "先用吸引清理术野，找到残端，再上夹或电凝，并说出发生了什么。") },
  spill: { title: w("Bile in the field", "术野中有胆汁"), how: w("Suction it away and say what you think is injured before you go on.", "先吸净，并在继续之前说出你认为哪里受损。") },
  over: { title: w("The operation is over", "手术结束"), how: w("", "") },
};
