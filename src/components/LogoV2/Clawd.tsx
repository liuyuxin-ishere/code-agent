import * as React from 'react'
import { Box, Text } from '../../ink.js'
import { MASCOT_NAME } from '../../branding/config.js'

export type ClawdPose = 'default' | 'arms-up' | 'look-left' | 'look-right'

type Props = {
  pose?: ClawdPose
}

const CAPYBARA_FRAMES: Record<ClawdPose, string[]> = {
  default: [
    '  n______n  ',
    ' ( ◕    ◕ ) ',
    ' (   oo   ) ',
    '  `------´  ',
  ],
  'look-left': [
    '  n______n  ',
    ' (◕     ◕ ) ',
    ' (  oo    ) ',
    '  `------´  ',
  ],
  'look-right': [
    '  n______n  ',
    ' ( ◕     ◕) ',
    ' (    oo  ) ',
    '  `------´  ',
  ],
  'arms-up': [
    ' \\ n______n /',
    ' ( ◕    ◕ ) ',
    ' (   Oo   ) ',
    '  `------´  ',
  ],
}

/** 终端吉祥物：水豚豆宝（替代 Clawd） */
export function Clawd({ pose = 'default' }: Props) {
  const lines = CAPYBARA_FRAMES[pose] ?? CAPYBARA_FRAMES.default
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <Text key={i} color="clawd_body">
          {line}
        </Text>
      ))}
      <Text dimColor>{MASCOT_NAME}</Text>
    </Box>
  )
}
