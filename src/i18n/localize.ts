import type { ReactNode } from 'react'
import React from 'react'
import {
  API_BILLING_LABEL,
  ASSISTANT_NAME,
  formatModelDisplayName,
  MASCOT_NAME,
  PRODUCT_NAME,
} from '../branding/config.js'
import { PATTERN_REPLACEMENTS, SPINNER_VERB_ZH } from './patterns.js'
import { PHRASES_ZH } from './phrases.js'

export function isChineseLocale(): boolean {
  const locale = process.env.CLAUDE_CODE_LOCALE?.toLowerCase()
  if (locale === 'en' || locale === 'en-us') return false
  return true
}

/** 品牌词替换（顺序：先长后短） */
function applyBrandReplacements(text: string): string {
  return text
    .replaceAll('Claude Code', PRODUCT_NAME)
    .replaceAll('Claude.ai', '模型服务')
    .replaceAll('Anthropic', '')
    .replaceAll('Clawd', MASCOT_NAME)
    .replaceAll('Claude', ASSISTANT_NAME)
    .replaceAll(`${PRODUCT_NAME}'ll`, `${PRODUCT_NAME}将`)
    .replace(/\s{2,}/g, ' ')
}

/** 将 Spinner 英文动词映射为中文（如 Proofing… -> 校对中…） */
function localizeSpinnerVerb(text: string): string {
  const match = text.match(/^(\w+)(…|\.\.\.)$/)
  if (!match) return text
  const zh = SPINNER_VERB_ZH[match[1]!]
  if (!zh) return text
  return `${zh}${match[2]}`
}

function applyPatternReplacements(text: string): string {
  let result = text
  for (const [pattern, replacement] of PATTERN_REPLACEMENTS) {
    result = result.replace(pattern, replacement)
  }
  return result
}

export function localizeUiString(text: string): string {
  if (!isChineseLocale() || !text) return text

  const trimmed = text.trim()
  if (PHRASES_ZH[trimmed]) return PHRASES_ZH[trimmed]

  // 先匹配英文模板，再替换品牌词，避免 Claude -> 助手 破坏正则
  let result = applyPatternReplacements(text)
  result = applyBrandReplacements(result)
  result = formatModelDisplayName(result)
  result = localizeSpinnerVerb(result)
  return result
}

export function localizeChildren(children: ReactNode): ReactNode {
  if (children == null || typeof children === 'boolean') return children
  if (typeof children === 'string') return localizeUiString(children)
  if (typeof children === 'number') return children
  if (Array.isArray(children)) {
    return children.map(child => localizeChildren(child))
  }
  if (React.isValidElement(children)) {
    const props = children.props as { children?: ReactNode }
    if (props.children != null) {
      return React.cloneElement(
        children,
        {},
        localizeChildren(props.children),
      )
    }
  }
  return children
}
