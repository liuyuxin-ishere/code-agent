import type { ReactNode } from 'react'
import React from 'react'
import { Text } from '../ink.js'
import { isChineseLocale, localizeUiString } from './localize.js'

export function localizedYesLabel(): string {
  return localizeUiString('Yes')
}

export function localizedNoLabel(): string {
  return localizeUiString('No')
}

export function localizedAcceptFeedbackPlaceholder(): string {
  return localizeUiString('and tell Claude what to do next')
}

export function localizedRejectFeedbackPlaceholder(): string {
  return localizeUiString('and tell Claude what to do differently')
}

export function localizedClaudeFolderSessionLabel(): string {
  return localizeUiString(
    'Yes, and allow Claude to edit its own settings for this session',
  )
}

export function localizedDuringSessionLabel(): string {
  return localizeUiString('Yes, during this session')
}

export function localizedSessionAllEditsLabel(shortcut: string): ReactNode {
  if (isChineseLocale()) {
    return (
      <Text>
        是，本会话允许所有编辑 <Text bold>({shortcut})</Text>
      </Text>
    )
  }
  return (
    <Text>
      Yes, allow all edits during this session <Text bold>({shortcut})</Text>
    </Text>
  )
}

export function localizedSessionReadLabel(dirName: string): ReactNode {
  if (isChineseLocale()) {
    return (
      <Text>
        是，本会话允许从 <Text bold>{dirName}/</Text> 读取
      </Text>
    )
  }
  return (
    <Text>
      Yes, allow reading from <Text bold>{dirName}/</Text> during this session
    </Text>
  )
}

export function localizedSessionEditsInDirLabel(
  dirName: string,
  shortcut: string,
): ReactNode {
  if (isChineseLocale()) {
    return (
      <Text>
        是，本会话允许编辑 <Text bold>{dirName}/</Text>{' '}
        <Text bold>({shortcut})</Text>
      </Text>
    )
  }
  return (
    <Text>
      Yes, allow all edits in <Text bold>{dirName}/</Text> during this session{' '}
      <Text bold>({shortcut})</Text>
    </Text>
  )
}

export function localizedCreateFileTitle(fileExists: boolean): string {
  return localizeUiString(fileExists ? 'Overwrite file' : 'Create file')
}

export function localizedCreateFileQuestion(
  fileExists: boolean,
  fileNameNode: ReactNode,
): ReactNode {
  if (isChineseLocale()) {
    return (
      <Text>
        是否要{fileExists ? '覆盖' : '创建'} {fileNameNode}？
      </Text>
    )
  }
  const actionText = fileExists ? 'overwrite' : 'create'
  return (
    <Text>
      Do you want to {actionText} {fileNameNode}?
    </Text>
  )
}

export function localizedPermissionFooter(showAmend: boolean): string {
  const base = localizeUiString('Esc to cancel')
  if (!showAmend) return base
  return base + localizeUiString(' · Tab to amend')
}

export function localizedEmptyContent(): string {
  return localizeUiString('(No content)')
}

export function localizedThisDirectory(): string {
  return isChineseLocale() ? '此目录' : 'this directory'
}
