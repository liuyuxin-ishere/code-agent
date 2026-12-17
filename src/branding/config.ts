import { capybara } from '../buddy/types.js'

/** 产品显示名称（替代 Claude Code） */
export const PRODUCT_NAME = '智码助手'

/** 助手称呼（替代 Claude） */
export const ASSISTANT_NAME = '助手'

/** 终端吉祥物名称 */
export const MASCOT_NAME = '豆宝'

/** Buddy 宠物固定为水豚 */
export const DEFAULT_MASCOT_SPECIES = capybara

/** 欢迎语 */
export const WELCOME_TITLE = `欢迎使用 ${PRODUCT_NAME}`

/** Kimi Code 2.7 模型显示名（兼容旧配置） */
export const KIMI_MODEL_DISPLAY = 'Kimi Code 2.7'

/** 默认智谱 GLM 显示名 */
export const GLM_MODEL_DISPLAY = 'GLM-5.2'

/** Kimi K3 显示名 */
export const KIMI_K3_MODEL_DISPLAY = 'Kimi K3'

/** DeepSeek V4 显示名 */
export const DEEPSEEK_V4_MODEL_DISPLAY = 'DeepSeek V4'

/** API 计费方式显示 */
export const API_BILLING_LABEL = 'API 按量计费'

/** 仅把「模型 ID 本身」映射为显示名；不要用 includes，否则路径如 _work_kimi-k3 会被误替换 */
export function formatModelDisplayName(model: string): string {
  const m = model.trim()
  // 允许 deepseek-v4-pro[1m] 这类后缀
  const base = m.replace(/\[1m\]$/i, '')

  if (base === 'kimi-for-coding' || base.startsWith('kimi-for-coding')) {
    return KIMI_MODEL_DISPLAY
  }
  if (base === 'kimi-k3' || base.startsWith('kimi-k3-')) {
    return KIMI_K3_MODEL_DISPLAY
  }
  if (
    base === 'deepseek-v4-pro' ||
    base === 'deepseek-v4-flash' ||
    base.startsWith('deepseek-v4')
  ) {
    return DEEPSEEK_V4_MODEL_DISPLAY
  }
  if (base === 'glm-5.2' || base.startsWith('glm-5.2')) {
    return GLM_MODEL_DISPLAY
  }
  return model
}

export const welcomeBack = (username: string | null): string =>
  username ? `欢迎回来，${username}！` : '欢迎回来！'
