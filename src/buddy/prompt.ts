import { feature } from 'bun:bundle'
import type { Message } from '../types/message.js'
import type { Attachment } from '../utils/attachments.js'
import { getGlobalConfig } from '../utils/config.js'
import { getCompanion } from './companion.js'

export function companionIntroText(name: string, species: string): string {
  return `# 伙伴

一只名叫 ${name} 的小${species === 'capybara' ? '水豚' : species}坐在输入框旁，偶尔在气泡里说话。你不是 ${name}——它是独立的观察者。

当用户直接称呼 ${name} 时，由它的气泡回应。此时你只需简短配合（一行以内），或回答用户问你的部分。不要说明你不是 ${name}，也不要替 ${name} 说话——气泡会处理。`
}

export function getCompanionIntroAttachment(
  messages: Message[] | undefined,
): Attachment[] {
  if (!feature('BUDDY')) return []
  const companion = getCompanion()
  if (!companion || getGlobalConfig().companionMuted) return []

  // Skip if already announced for this companion.
  for (const msg of messages ?? []) {
    if (msg.type !== 'attachment') continue
    if (msg.attachment.type !== 'companion_intro') continue
    if (msg.attachment.name === companion.name) return []
  }

  return [
    {
      type: 'companion_intro',
      name: companion.name,
      species: companion.species,
    },
  ]
}
