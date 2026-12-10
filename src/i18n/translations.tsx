import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  Live2DPartMeta,
  ParamGroupId,
  ParamId,
  RenderOptions,
  StudioCharacter,
  TrackingMode,
} from '../types/live2d';

export type Locale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko';

export interface LocaleMeta {
  id: Locale;
  nativeName: string;
  shortCode: string;
  htmlLang: string;
}

export const LOCALES: LocaleMeta[] = [
  { id: 'zh-CN', nativeName: '简体中文', shortCode: '简', htmlLang: 'zh-CN' },
  { id: 'zh-TW', nativeName: '繁體中文', shortCode: '繁', htmlLang: 'zh-TW' },
  { id: 'en', nativeName: 'English', shortCode: 'EN', htmlLang: 'en' },
  { id: 'ja', nativeName: '日本語', shortCode: '日', htmlLang: 'ja' },
  { id: 'ko', nativeName: '한국어', shortCode: '한', htmlLang: 'ko' },
];

const STORAGE_KEY = 'live2d-studio-locale';

export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY) as Locale | null;
    if (saved && LOCALES.some((l) => l.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  const nav = (navigator.language || 'zh-CN').toLowerCase();
  if (nav.startsWith('zh-tw') || nav.startsWith('zh-hk') || nav.startsWith('zh-hant')) return 'zh-TW';
  if (nav.startsWith('zh')) return 'zh-CN';
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('ko')) return 'ko';
  return 'en';
}

export interface TranslationDict {
  // Modes
  modeCursor: string;
  modeCursorShort: string;
  modeDemo: string;
  modeWebcam: string;
  modeManual: string;
  // Top bar & tools
  wireframe: string;
  snapshot: string;
  toggleTheme: string;
  switchLanguage: string;
  bgStudio: string;
  bgDark: string;
  bgTransparent: string;
  bgChroma: string;
  switchBg: string;
  recenter: string;
  zoomIn: string;
  zoomOut: string;
  // Expressions & vowels
  expressions: string;
  expressionsTitle: string;
  vowels: string;
  vowelsAiueo: string;
  vowelRest: string;
  // Tracking
  tracking: string;
  liveTracking: string;
  cameraOff: string;
  startingCamera: string;
  startTracking: string;
  startFrontTracking: string;
  stopTracking: string;
  captured: string;
  waitingFace: string;
  privacy: string;
  privacyLandmarksOnly: string;
  calibrate: string;
  mirror: string;
  audioLipSync: string;
  sensitivity: string;
  landmarks: string;
  smoothing: string;
  headGain: string;
  exprGain: string;
  // Inspector tabs & labels
  tabParams: string;
  tabParts: string;
  tabPhysics: string;
  doubleClickReset: string;
  reset: string;
  exportJson: string;
  exportRigJson: string;
  layersCount: string;
  filterAll: string;
  filterFace: string;
  filterHair: string;
  filterBody: string;
  filterAccessory: string;
  // Physics
  physicsEngine: string;
  autoBreath: string;
  autoBlink: string;
  ledGlow: string;
  hairStiffness: string;
  hairDamping: string;
  eyeJelly: string;
  clothIntensity: string;
  earBounce: string;
  breathSpeed: string;
  blinkInterval: string;
  maskBadge: string;
  // Loading / errors / toasts
  loadingModel: string;
  loadFailed: string;
  toastTrackingOn: string;
  toastCameraFailed: string;
  toastTrackingOff: string;
  toastCalibrated: string;
  toastAudioOn: string;
  toastAudioOff: string;
  toastMicDenied: string;
  toastParamsReset: string;
  toastSnapshotSaved: string;
  toastExported: string;
  toastViewReset: string;
  // First-visit brand guide
  guideTitle: string;
  guideDesc: string;
  guideCta: string;
  guideDismiss: string;
  xPostLabel: string;
  xPostTooltip: string;
  githubTooltip: string;
  previewLayer: string;
  previewBackdrop: string;
  downloadPng: string;
  fitView: string;
  // Param groups
  paramGroups: Record<ParamGroupId, string>;
  // Expressions
  exprNames: Record<string, string>;
  // Characters
  charNames: Record<StudioCharacter['id'], { name: string; studioTitle: string }>;
  // Params
  paramLabels: Record<ParamId, string>;
}

const ZH_CN: TranslationDict = {
  modeCursor: '光标跟随',
  modeCursorShort: '跟随',
  modeDemo: '演示',
  modeWebcam: '面捕',
  modeManual: '手动',
  wireframe: '线框',
  snapshot: '快照',
  toggleTheme: '切换明暗主题',
  switchLanguage: '切换语言',
  bgStudio: '网格',
  bgDark: '暗夜',
  bgTransparent: '透明',
  bgChroma: '绿幕',
  switchBg: '切换背景',
  recenter: '居中',
  zoomIn: '放大画布',
  zoomOut: '缩小画布',
  expressions: '表情',
  expressionsTitle: '表情与口型',
  vowels: '口型',
  vowelsAiueo: '口型 (AIUEO)',
  vowelRest: '闭',
  tracking: '面捕',
  liveTracking: '实时面捕',
  cameraOff: '未开启摄像头',
  startingCamera: '正在启动...',
  startTracking: '开启面捕',
  startFrontTracking: '开启前置面捕',
  stopTracking: '停止面捕',
  captured: '已捕捉',
  waitingFace: '等待人脸',
  privacy: '隐私',
  privacyLandmarksOnly: '仅捕捉点',
  calibrate: '校准',
  mirror: '镜像',
  audioLipSync: '音捕',
  sensitivity: '灵敏度',
  landmarks: '点云',
  smoothing: '平滑度',
  headGain: '头部增益',
  exprGain: '表情增益',
  tabParams: '参数',
  tabParts: '图层',
  tabPhysics: '物理',
  doubleClickReset: '双击滑块重置单项',
  reset: '重置',
  exportJson: '导出',
  exportRigJson: '导出 rig.json',
  layersCount: '图层',
  filterAll: '全部',
  filterFace: '面部',
  filterHair: '头发',
  filterBody: '身体',
  filterAccessory: '配饰',
  physicsEngine: '物理引擎',
  autoBreath: '自然呼吸',
  autoBlink: '自动眨眼',
  ledGlow: '霓虹脉动',
  hairStiffness: '发丝弹性',
  hairDamping: '阻尼系数',
  eyeJelly: '果冻眼',
  clothIntensity: '布料裙摆',
  earBounce: '头饰弹性',
  breathSpeed: '呼吸速率',
  blinkInterval: '眨眼间隔',
  maskBadge: '蒙版',
  loadingModel: '正在加载模型...',
  loadFailed: '模型加载失败',
  toastTrackingOn: '面捕已开启',
  toastCameraFailed: '摄像头启动失败',
  toastTrackingOff: '已关闭面捕',
  toastCalibrated: '已校准',
  toastAudioOn: '音频口型已开启',
  toastAudioOff: '已关闭音频口型',
  toastMicDenied: '无法访问麦克风',
  toastParamsReset: '参数已重置',
  toastSnapshotSaved: '快照已保存',
  toastExported: '已导出 rig.json',
  toastViewReset: '视角已居中',
  guideTitle: '探索 LangCore 语核',
  guideDesc: '了解语核酱背后的 AI 生态与产品',
  guideCta: '去看看',
  guideDismiss: '关闭引导',
  xPostLabel: '推文',
  xPostTooltip: '前往 X (Twitter) 查看讨论',
  githubTooltip: '查看 GitHub 开源仓库',
  previewLayer: '放大预览图层',
  previewBackdrop: '切换底色',
  downloadPng: '下载 PNG',
  fitView: '适配',
  paramGroups: {
    head: '头部',
    eyes: '眼部',
    mouth: '口部',
    brows: '眉毛',
    body: '身体',
    physics: '物理输出',
  },
  exprNames: {
    default: '默认',
    happy: '开心',
    focused: '专注',
    amused: '俏皮眨眼',
    sleepy: '困倦',
    shy: '鼓腮害羞',
    surprised: '星芒惊喜',
    smug: '得意坏笑',
  },
  charNames: {
    langcore: { name: '星猫小魔女', studioTitle: '星猫小魔女 Studio' },
  },
  paramLabels: {
    ParamAngleX: '左右转 (X)',
    ParamAngleY: '上下抬 (Y)',
    ParamAngleZ: '倾斜 (Z)',
    ParamEyeLOpen: '左眼开合',
    ParamEyeROpen: '右眼开合',
    ParamEyeLSmile: '左眼微笑',
    ParamEyeRSmile: '右眼微笑',
    ParamEyeBallX: '视线水平',
    ParamEyeBallY: '视线垂直',
    ParamEyeStarry: '星星眼',
    ParamBrowLY: '左眉上下',
    ParamBrowRY: '右眉上下',
    ParamBrowLAngle: '左眉角度',
    ParamBrowRAngle: '右眉角度',
    ParamBrowLForm: '左眉弯曲',
    ParamBrowRForm: '右眉弯曲',
    ParamMouthOpenY: '张口幅度',
    ParamMouthForm: '微笑 / 嘟嘴',
    ParamMouthFunnel: '圆唇 (O)',
    ParamMouthPucker: '撅嘴 (U)',
    ParamMouthX: '嘴角歪斜',
    ParamCheek: '脸颊泛红',
    ParamCheekPuff: '脸颊鼓腮',
    ParamBodyAngleX: '身体左右',
    ParamBodyAngleY: '身体前后',
    ParamBodyAngleZ: '身体侧倾',
    ParamBreath: '呼吸起伏',
    ParamArmL: '左臂摆动',
    ParamArmR: '右臂摆动',
    ParamHairFront: '刘海摆动',
    ParamHairSide1: '侧发中段',
    ParamHairSide2: '侧发尾段',
    ParamHairBack1: '后发中段',
    ParamHairBack2: '后发尾段',
    ParamAhoge: '呆毛弹性',
    ParamCatEarBounce: '头饰弹跳',
    ParamCatEarGlow: '高光脉冲',
    ParamEyeJellyX: '果冻眼 X',
    ParamEyeJellyY: '果冻眼 Y',
    ParamLashWiggle: '睫毛微颤',
    ParamSkirtSway: '裙摆物理',
    ParamRibbonSway: '飘带物理',
  },
};

const ZH_TW: TranslationDict = {
  modeCursor: '游標跟隨',
  modeCursorShort: '跟隨',
  modeDemo: '展示',
  modeWebcam: '面捕',
  modeManual: '手動',
  wireframe: '線框',
  snapshot: '快照',
  toggleTheme: '切換明暗主題',
  switchLanguage: '切換語言',
  bgStudio: '網格',
  bgDark: '暗夜',
  bgTransparent: '透明',
  bgChroma: '綠幕',
  switchBg: '切換背景',
  recenter: '置中',
  zoomIn: '放大畫布',
  zoomOut: '縮小畫布',
  expressions: '表情',
  expressionsTitle: '表情與口型',
  vowels: '口型',
  vowelsAiueo: '口型 (AIUEO)',
  vowelRest: '閉',
  tracking: '面捕',
  liveTracking: '即時面捕',
  cameraOff: '未開啟攝影機',
  startingCamera: '啟動中...',
  startTracking: '開啟面捕',
  startFrontTracking: '開啟前置面捕',
  stopTracking: '停止面捕',
  captured: '已捕捉',
  waitingFace: '等待人臉',
  privacy: '隱私',
  privacyLandmarksOnly: '僅捕捉點',
  calibrate: '校準',
  mirror: '鏡像',
  audioLipSync: '音捕',
  sensitivity: '靈敏度',
  landmarks: '點雲',
  smoothing: '平滑度',
  headGain: '頭部增益',
  exprGain: '表情增益',
  tabParams: '參數',
  tabParts: '圖層',
  tabPhysics: '物理',
  doubleClickReset: '連點滑桿重設單項',
  reset: '重設',
  exportJson: '匯出',
  exportRigJson: '匯出 rig.json',
  layersCount: '圖層',
  filterAll: '全部',
  filterFace: '臉部',
  filterHair: '頭髮',
  filterBody: '身體',
  filterAccessory: '配飾',
  physicsEngine: '物理引擎',
  autoBreath: '自然呼吸',
  autoBlink: '自動眨眼',
  ledGlow: '霓虹脈動',
  hairStiffness: '髮絲彈性',
  hairDamping: '阻尼係數',
  eyeJelly: '果凍眼',
  clothIntensity: '布料裙襬',
  earBounce: '頭飾彈性',
  breathSpeed: '呼吸速率',
  blinkInterval: '眨眼間隔',
  maskBadge: '遮罩',
  loadingModel: '正在載入模型...',
  loadFailed: '模型載入失敗',
  toastTrackingOn: '面捕已開啟',
  toastCameraFailed: '攝影機啟動失敗',
  toastTrackingOff: '已關閉面捕',
  toastCalibrated: '已校準',
  toastAudioOn: '音訊口型已開啟',
  toastAudioOff: '已關閉音訊口型',
  toastMicDenied: '無法存取麥克風',
  toastParamsReset: '參數已重設',
  toastSnapshotSaved: '快照已儲存',
  toastExported: '已匯出 rig.json',
  toastViewReset: '視角已置中',
  guideTitle: '探索 LangCore 語核',
  guideDesc: '了解語核醬背後的 AI 生態與產品',
  guideCta: '去看看',
  guideDismiss: '關閉引導',
  xPostLabel: '貼文',
  xPostTooltip: '前往 X (Twitter) 查看討論',
  githubTooltip: '查看 GitHub 開源倉庫',
  previewLayer: '放大預覽圖層',
  previewBackdrop: '切換底色',
  downloadPng: '下載 PNG',
  fitView: '適配',
  paramGroups: {
    head: '頭部',
    eyes: '眼部',
    mouth: '口部',
    brows: '眉毛',
    body: '身體',
    physics: '物理輸出',
  },
  exprNames: {
    default: '預設',
    happy: '開心',
    focused: '專注',
    amused: '俏皮眨眼',
    sleepy: '睏倦',
    shy: '鼓腮害羞',
    surprised: '星芒驚喜',
    smug: '得意壞笑',
  },
  charNames: {
    langcore: { name: '星貓小魔女', studioTitle: '星貓小魔女 Studio' },
  },
  paramLabels: {
    ParamAngleX: '左右轉 (X)',
    ParamAngleY: '上下抬 (Y)',
    ParamAngleZ: '傾斜 (Z)',
    ParamEyeLOpen: '左眼開合',
    ParamEyeROpen: '右眼開合',
    ParamEyeLSmile: '左眼微笑',
    ParamEyeRSmile: '右眼微笑',
    ParamEyeBallX: '視線水平',
    ParamEyeBallY: '視線垂直',
    ParamEyeStarry: '星星眼',
    ParamBrowLY: '左眉上下',
    ParamBrowRY: '右眉上下',
    ParamBrowLAngle: '左眉角度',
    ParamBrowRAngle: '右眉角度',
    ParamBrowLForm: '左眉彎曲',
    ParamBrowRForm: '右眉彎曲',
    ParamMouthOpenY: '張口幅度',
    ParamMouthForm: '微笑 / 嘟嘴',
    ParamMouthFunnel: '圓唇 (O)',
    ParamMouthPucker: '撅嘴 (U)',
    ParamMouthX: '嘴角歪斜',
    ParamCheek: '臉頰泛紅',
    ParamCheekPuff: '臉頰鼓腮',
    ParamBodyAngleX: '身體左右',
    ParamBodyAngleY: '身體前後',
    ParamBodyAngleZ: '身體側傾',
    ParamBreath: '呼吸起伏',
    ParamArmL: '左臂擺動',
    ParamArmR: '右臂擺動',
    ParamHairFront: '瀏海擺動',
    ParamHairSide1: '側髮中段',
    ParamHairSide2: '側髮尾段',
    ParamHairBack1: '後髮中段',
    ParamHairBack2: '後髮尾段',
    ParamAhoge: '呆毛彈性',
    ParamCatEarBounce: '頭飾彈跳',
    ParamCatEarGlow: '高光脈衝',
    ParamEyeJellyX: '果凍眼 X',
    ParamEyeJellyY: '果凍眼 Y',
    ParamLashWiggle: '睫毛微顫',
    ParamSkirtSway: '裙襬物理',
    ParamRibbonSway: '飄帶物理',
  },
};

const EN: TranslationDict = {
  modeCursor: 'Follow',
  modeCursorShort: 'Follow',
  modeDemo: 'Demo',
  modeWebcam: 'Track',
  modeManual: 'Manual',
  wireframe: 'Mesh',
  snapshot: 'Snap',
  toggleTheme: 'Toggle theme',
  switchLanguage: 'Language',
  bgStudio: 'Grid',
  bgDark: 'Dark',
  bgTransparent: 'Alpha',
  bgChroma: 'Green',
  switchBg: 'Background',
  recenter: 'Reset',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  expressions: 'Expressions',
  expressionsTitle: 'Expressions & Lips',
  vowels: 'Vowels',
  vowelsAiueo: 'Vowels (AIUEO)',
  vowelRest: 'Rest',
  tracking: 'Face Track',
  liveTracking: 'Live Tracking',
  cameraOff: 'Camera off',
  startingCamera: 'Starting...',
  startTracking: 'Start Tracking',
  startFrontTracking: 'Start Front Camera',
  stopTracking: 'Stop Tracking',
  captured: 'Locked',
  waitingFace: 'No Face',
  privacy: 'Privacy',
  privacyLandmarksOnly: 'Mesh Only',
  calibrate: 'Zero',
  mirror: 'Mirror',
  audioLipSync: 'Audio',
  sensitivity: 'Sensitivity',
  landmarks: 'Points',
  smoothing: 'Smoothing',
  headGain: 'Head Gain',
  exprGain: 'Expr Gain',
  tabParams: 'Params',
  tabParts: 'Layers',
  tabPhysics: 'Physics',
  doubleClickReset: 'Double-click slider to reset',
  reset: 'Reset',
  exportJson: 'Export',
  exportRigJson: 'Export rig.json',
  layersCount: 'Layers',
  filterAll: 'All',
  filterFace: 'Face',
  filterHair: 'Hair',
  filterBody: 'Body',
  filterAccessory: 'Acc',
  physicsEngine: 'Physics',
  autoBreath: 'Breathing',
  autoBlink: 'Auto Blink',
  ledGlow: 'Glow Pulse',
  hairStiffness: 'Hair Spring',
  hairDamping: 'Damping',
  eyeJelly: 'Eye Jelly',
  clothIntensity: 'Cloth Sway',
  earBounce: 'Acc Bounce',
  breathSpeed: 'Breath Rate',
  blinkInterval: 'Blink Interval',
  maskBadge: 'Mask',
  loadingModel: 'Loading model...',
  loadFailed: 'Failed to load model',
  toastTrackingOn: 'Face tracking active',
  toastCameraFailed: 'Camera failed to start',
  toastTrackingOff: 'Tracking stopped',
  toastCalibrated: 'Calibrated',
  toastAudioOn: 'Audio lip-sync on',
  toastAudioOff: 'Audio lip-sync off',
  toastMicDenied: 'Microphone unavailable',
  toastParamsReset: 'Parameters reset',
  toastSnapshotSaved: 'Snapshot saved',
  toastExported: 'Exported rig.json',
  toastViewReset: 'View recentered',
  guideTitle: 'Discover LangCore',
  guideDesc: 'Explore the AI ecosystem behind her',
  guideCta: 'Visit',
  guideDismiss: 'Dismiss',
  xPostLabel: 'X Post',
  xPostTooltip: 'View post on X (Twitter)',
  githubTooltip: 'View GitHub Repository',
  previewLayer: 'Inspect Layer',
  previewBackdrop: 'Backdrop',
  downloadPng: 'Download PNG',
  fitView: 'Fit',
  paramGroups: {
    head: 'Head',
    eyes: 'Eyes',
    mouth: 'Mouth',
    brows: 'Brows',
    body: 'Body',
    physics: 'Physics Output',
  },
  exprNames: {
    default: 'Neutral',
    happy: 'Happy',
    focused: 'Focused',
    amused: 'Wink',
    sleepy: 'Sleepy',
    shy: 'Shy Pout',
    surprised: 'Starry',
    smug: 'Smug',
  },
  charNames: {
    langcore: { name: 'StarCat Chibi', studioTitle: 'StarCat Chibi Studio' },
  },
  paramLabels: {
    ParamAngleX: 'Head Yaw (X)',
    ParamAngleY: 'Head Pitch (Y)',
    ParamAngleZ: 'Head Roll (Z)',
    ParamEyeLOpen: 'Left Eye Open',
    ParamEyeROpen: 'Right Eye Open',
    ParamEyeLSmile: 'Left Eye Smile',
    ParamEyeRSmile: 'Right Eye Smile',
    ParamEyeBallX: 'Gaze X',
    ParamEyeBallY: 'Gaze Y',
    ParamEyeStarry: 'Starry Eyes',
    ParamBrowLY: 'Left Brow Y',
    ParamBrowRY: 'Right Brow Y',
    ParamBrowLAngle: 'Left Brow Angle',
    ParamBrowRAngle: 'Right Brow Angle',
    ParamBrowLForm: 'Left Brow Form',
    ParamBrowRForm: 'Right Brow Form',
    ParamMouthOpenY: 'Mouth Open',
    ParamMouthForm: 'Smile / Pout',
    ParamMouthFunnel: 'Funnel (O)',
    ParamMouthPucker: 'Pucker (U)',
    ParamMouthX: 'Mouth Shift X',
    ParamCheek: 'Cheek Blush',
    ParamCheekPuff: 'Cheek Puff',
    ParamBodyAngleX: 'Body Yaw',
    ParamBodyAngleY: 'Body Pitch',
    ParamBodyAngleZ: 'Body Roll',
    ParamBreath: 'Breathing',
    ParamArmL: 'Left Arm',
    ParamArmR: 'Right Arm',
    ParamHairFront: 'Bangs Sway',
    ParamHairSide1: 'Side Hair Mid',
    ParamHairSide2: 'Side Hair Tip',
    ParamHairBack1: 'Back Hair Mid',
    ParamHairBack2: 'Back Hair Tip',
    ParamAhoge: 'Ahoge Bounce',
    ParamCatEarBounce: 'Acc Bounce',
    ParamCatEarGlow: 'Glow Pulse',
    ParamEyeJellyX: 'Eye Jelly X',
    ParamEyeJellyY: 'Eye Jelly Y',
    ParamLashWiggle: 'Lash Wiggle',
    ParamSkirtSway: 'Skirt Sway',
    ParamRibbonSway: 'Ribbon Sway',
  },
};

const JA: TranslationDict = {
  modeCursor: 'カーソル追従',
  modeCursorShort: '追従',
  modeDemo: 'デモ',
  modeWebcam: 'トラッキング',
  modeManual: '手動',
  wireframe: 'メッシュ',
  snapshot: '撮影',
  toggleTheme: 'テーマ切替',
  switchLanguage: '言語切替',
  bgStudio: 'グリッド',
  bgDark: 'ダーク',
  bgTransparent: '透過',
  bgChroma: 'クロマ',
  switchBg: '背景切替',
  recenter: '中央',
  zoomIn: '拡大',
  zoomOut: '縮小',
  expressions: '表情',
  expressionsTitle: '表情・口形',
  vowels: '口形',
  vowelsAiueo: '母音 (AIUEO)',
  vowelRest: '閉',
  tracking: '顔認識',
  liveTracking: 'リアルタイム顔認識',
  cameraOff: 'カメラ未起動',
  startingCamera: '起動中...',
  startTracking: 'トラッキング開始',
  startFrontTracking: 'フロントカメラ開始',
  stopTracking: 'トラッキング停止',
  captured: '認識中',
  waitingFace: '顔待機中',
  privacy: '非表示',
  privacyLandmarksOnly: '点群のみ',
  calibrate: '補正',
  mirror: '反転',
  audioLipSync: '音声',
  sensitivity: '感度',
  landmarks: '点群',
  smoothing: 'スムージング',
  headGain: '頭部ゲイン',
  exprGain: '表情ゲイン',
  tabParams: 'パラメータ',
  tabParts: 'レイヤー',
  tabPhysics: '物理',
  doubleClickReset: 'ダブルクリックで項目リセット',
  reset: 'リセット',
  exportJson: '出力',
  exportRigJson: 'rig.json を出力',
  layersCount: 'レイヤー',
  filterAll: 'すべて',
  filterFace: '顔',
  filterHair: '髪',
  filterBody: '体',
  filterAccessory: '装飾',
  physicsEngine: '物理演算',
  autoBreath: '自動呼吸',
  autoBlink: '自動まばたき',
  ledGlow: '発光パルス',
  hairStiffness: '髪の硬さ',
  hairDamping: '減衰',
  eyeJelly: '瞳ぷるぷる',
  clothIntensity: '衣装の揺れ',
  earBounce: '装飾の弾み',
  breathSpeed: '呼吸速度',
  blinkInterval: 'まばたき間隔',
  maskBadge: 'マスク',
  loadingModel: 'モデルを読み込み中...',
  loadFailed: '読み込みに失敗しました',
  toastTrackingOn: '顔認識を開始しました',
  toastCameraFailed: 'カメラ起動に失敗しました',
  toastTrackingOff: '顔認識を停止しました',
  toastCalibrated: '基準位置を補正しました',
  toastAudioOn: '音声リップシンク ON',
  toastAudioOff: '音声リップシンク OFF',
  toastMicDenied: 'マイクにアクセスできません',
  toastParamsReset: 'パラメータをリセットしました',
  toastSnapshotSaved: 'スナップショットを保存しました',
  toastExported: 'rig.json を出力しました',
  toastViewReset: '表示を中央に戻しました',
  guideTitle: 'LangCore をチェック',
  guideDesc: '語核ちゃんの AI エコシステムを見る',
  guideCta: '公式サイトへ',
  guideDismiss: '閉じる',
  xPostLabel: 'X 投稿',
  xPostTooltip: 'X (Twitter) で投稿を見る',
  githubTooltip: 'GitHub リポジトリを見る',
  previewLayer: 'レイヤー拡大プレビュー',
  previewBackdrop: '背景切替',
  downloadPng: 'PNG 保存',
  fitView: '全体',
  paramGroups: {
    head: '頭部',
    eyes: '目',
    mouth: '口',
    brows: '眉',
    body: '体',
    physics: '物理出力',
  },
  exprNames: {
    default: 'デフォルト',
    happy: '笑顔',
    focused: '集中',
    amused: 'ウインク',
    sleepy: '眠い',
    shy: '照れ・ぷく顔',
    surprised: 'キラキラ',
    smug: 'ドヤ顔',
  },
  charNames: {
    langcore: { name: '星猫チビ', studioTitle: '星猫チビ Studio' },
  },
  paramLabels: {
    ParamAngleX: '角度 X',
    ParamAngleY: '角度 Y',
    ParamAngleZ: '角度 Z',
    ParamEyeLOpen: '左目 開閉',
    ParamEyeROpen: '右目 開閉',
    ParamEyeLSmile: '左目 笑顔',
    ParamEyeRSmile: '右目 笑顔',
    ParamEyeBallX: '視線 X',
    ParamEyeBallY: '視線 Y',
    ParamEyeStarry: '星目',
    ParamBrowLY: '左眉 上下',
    ParamBrowRY: '右眉 上下',
    ParamBrowLAngle: '左眉 角度',
    ParamBrowRAngle: '右眉 角度',
    ParamBrowLForm: '左眉 変形',
    ParamBrowRForm: '右眉 変形',
    ParamMouthOpenY: '口 開閉',
    ParamMouthForm: '口 変形',
    ParamMouthFunnel: 'すぼめ (O)',
    ParamMouthPucker: '突き出し (U)',
    ParamMouthX: '口 左右',
    ParamCheek: '頬赤らめ',
    ParamCheekPuff: '頬ふくらみ',
    ParamBodyAngleX: '体 回転 X',
    ParamBodyAngleY: '体 回転 Y',
    ParamBodyAngleZ: '体 傾き Z',
    ParamBreath: '呼吸',
    ParamArmL: '左腕',
    ParamArmR: '右腕',
    ParamHairFront: '前髪揺れ',
    ParamHairSide1: '横髪 中段',
    ParamHairSide2: '横髪 毛先',
    ParamHairBack1: '後髪 中段',
    ParamHairBack2: '後髪 毛先',
    ParamAhoge: 'アホ毛',
    ParamCatEarBounce: '装飾の揺れ',
    ParamCatEarGlow: '発光パルス',
    ParamEyeJellyX: '瞳揺れ X',
    ParamEyeJellyY: '瞳揺れ Y',
    ParamLashWiggle: 'まつ毛揺れ',
    ParamSkirtSway: 'スカート揺れ',
    ParamRibbonSway: 'リボン揺れ',
  },
};

const KO: TranslationDict = {
  modeCursor: '커서 추적',
  modeCursorShort: '추적',
  modeDemo: '데모',
  modeWebcam: '페이스캠',
  modeManual: '수동',
  wireframe: '메시',
  snapshot: '스냅샷',
  toggleTheme: '테마 전환',
  switchLanguage: '언어 변경',
  bgStudio: '그리드',
  bgDark: '다크',
  bgTransparent: '투명',
  bgChroma: '크로마',
  switchBg: '배경 전환',
  recenter: '중앙',
  zoomIn: '확대',
  zoomOut: '축소',
  expressions: '표정',
  expressionsTitle: '표정 및 입모양',
  vowels: '입모양',
  vowelsAiueo: '모음 (AIUEO)',
  vowelRest: '닫힘',
  tracking: '페이스트래킹',
  liveTracking: '실시간 트래킹',
  cameraOff: '카메라 꺼짐',
  startingCamera: '시작 중...',
  startTracking: '트래킹 시작',
  startFrontTracking: '전면 카메라 시작',
  stopTracking: '트래킹 중지',
  captured: '인식됨',
  waitingFace: '얼굴 대기',
  privacy: '익명',
  privacyLandmarksOnly: '포인트만',
  calibrate: '보정',
  mirror: '좌우반전',
  audioLipSync: '음성',
  sensitivity: '감도',
  landmarks: '포인트',
  smoothing: '부드러움',
  headGain: '머리 감도',
  exprGain: '표정 감도',
  tabParams: '파라미터',
  tabParts: '레이어',
  tabPhysics: '물리',
  doubleClickReset: '슬라이더 더블클릭으로 초기화',
  reset: '초기화',
  exportJson: '내보내기',
  exportRigJson: 'rig.json 내보내기',
  layersCount: '레이어',
  filterAll: '전체',
  filterFace: '얼굴',
  filterHair: '헤어',
  filterBody: '바디',
  filterAccessory: '소품',
  physicsEngine: '물리 엔진',
  autoBreath: '자연 호흡',
  autoBlink: '자동 깜박임',
  ledGlow: '글로우 펄스',
  hairStiffness: '헤어 탄성',
  hairDamping: '감쇠 계수',
  eyeJelly: '눈동자 젤리',
  clothIntensity: '의상 흔들림',
  earBounce: '장식 탄성',
  breathSpeed: '호흡 속도',
  blinkInterval: '깜박임 간격',
  maskBadge: '마스크',
  loadingModel: '모델 불러오는 중...',
  loadFailed: '모델 로드 실패',
  toastTrackingOn: '페이스트래킹 시작됨',
  toastCameraFailed: '카메라 시작 실패',
  toastTrackingOff: '트래킹 중지됨',
  toastCalibrated: '중립 보정 완료',
  toastAudioOn: '음성 립싱크 켜짐',
  toastAudioOff: '음성 립싱크 꺼짐',
  toastMicDenied: '마이크 접근 불가',
  toastParamsReset: '파라미터 초기화됨',
  toastSnapshotSaved: '스냅샷 저장됨',
  toastExported: 'rig.json 내보내기 완료',
  toastViewReset: '화면 중앙 정렬됨',
  guideTitle: 'LangCore 살펴보기',
  guideDesc: '랑코어 AI 생태계와 제품을 만나보세요',
  guideCta: '방문하기',
  guideDismiss: '닫기',
  xPostLabel: 'X 게시물',
  xPostTooltip: 'X (Twitter) 게시물 보기',
  githubTooltip: 'GitHub 저장소 보기',
  previewLayer: '레이어 확대 미리보기',
  previewBackdrop: '배경 전환',
  downloadPng: 'PNG 저장',
  fitView: '맞춤',
  paramGroups: {
    head: '머리',
    eyes: '눈',
    mouth: '입',
    brows: '눈썹',
    body: '바디',
    physics: '물리 출력',
  },
  exprNames: {
    default: '기본',
    happy: '행복',
    focused: '집중',
    amused: '윙크',
    sleepy: '졸림',
    shy: '볼빵빵',
    surprised: '반짝임',
    smug: '능글미소',
  },
  charNames: {
    langcore: { name: '별고양이 치비', studioTitle: '별고양이 치비 Studio' },
  },
  paramLabels: {
    ParamAngleX: '고개 좌우 (X)',
    ParamAngleY: '고개 상하 (Y)',
    ParamAngleZ: '고개 기울기 (Z)',
    ParamEyeLOpen: '왼쪽 눈 개폐',
    ParamEyeROpen: '오른쪽 눈 개폐',
    ParamEyeLSmile: '왼쪽 눈 미소',
    ParamEyeRSmile: '오른쪽 눈 미소',
    ParamEyeBallX: '시선 좌우',
    ParamEyeBallY: '시선 상하',
    ParamEyeStarry: '별빛 눈동자',
    ParamBrowLY: '왼쪽 눈썹 상하',
    ParamBrowRY: '오른쪽 눈썹 상하',
    ParamBrowLAngle: '왼쪽 눈썹 각도',
    ParamBrowRAngle: '오른쪽 눈썹 각도',
    ParamBrowLForm: '왼쪽 눈썹 굴곡',
    ParamBrowRForm: '오른쪽 눈썹 굴곡',
    ParamMouthOpenY: '입 벌림',
    ParamMouthForm: '미소 / 뾰로통',
    ParamMouthFunnel: '둥근 입 (O)',
    ParamMouthPucker: '내민 입 (U)',
    ParamMouthX: '입꼬리 이동',
    ParamCheek: '볼 홍조',
    ParamCheekPuff: '볼 부풀리기',
    ParamBodyAngleX: '몸 좌우',
    ParamBodyAngleY: '몸 앞뒤',
    ParamBodyAngleZ: '몸 기울기',
    ParamBreath: '호흡',
    ParamArmL: '왼팔 스윙',
    ParamArmR: '오른팔 스윙',
    ParamHairFront: '앞머리 흔들림',
    ParamHairSide1: '옆머리 중단',
    ParamHairSide2: '옆머리 끝단',
    ParamHairBack1: '뒷머리 중단',
    ParamHairBack2: '뒷머리 끝단',
    ParamAhoge: '바보털 탄성',
    ParamCatEarBounce: '장식 바운스',
    ParamCatEarGlow: '발광 펄스',
    ParamEyeJellyX: '눈 젤리 X',
    ParamEyeJellyY: '눈 젤리 Y',
    ParamLashWiggle: '속눈썹 떨림',
    ParamSkirtSway: '치마 흔들림',
    ParamRibbonSway: '리본 흔들림',
  },
};

const DICTIONARIES: Record<Locale, TranslationDict> = {
  'zh-CN': ZH_CN,
  'zh-TW': ZH_TW,
  en: EN,
  ja: JA,
  ko: KO,
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  t: TranslationDict;
  getBgLabel: (bg: RenderOptions['backgroundStyle']) => string;
  getModeLabel: (mode: TrackingMode, compact?: boolean) => string;
  getPartLabel: (part: Live2DPartMeta) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const meta = LOCALES.find((l) => l.id === locale);
    if (meta) {
      document.documentElement.lang = meta.htmlLang;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const t = DICTIONARIES[locale];
    return {
      locale,
      setLocale,
      t,
      getBgLabel: (bg) => {
        if (bg === 'studio') return t.bgStudio;
        if (bg === 'dark') return t.bgDark;
        if (bg === 'transparent') return t.bgTransparent;
        return t.bgChroma;
      },
      getModeLabel: (mode, compact = false) => {
        if (mode === 'cursor') return compact ? t.modeCursorShort : t.modeCursor;
        if (mode === 'demo') return t.modeDemo;
        if (mode === 'webcam') return t.modeWebcam;
        return t.modeManual;
      },
      getPartLabel: (part) => {
        if (locale === 'zh-CN' || locale === 'zh-TW') {
          return part.nameZh.replace(/（[^）]*）/g, '').trim();
        }
        return part.name;
      },
    };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
