import React from 'react'
import { Box, Text } from 'src/ink.js'
import { MASCOT_NAME, WELCOME_TITLE } from '../../branding/config.js'

const CAPYBARA_ART = [
  '            ',
  '  n______n  ',
  ' ( ◕    ◕ ) ',
  ' (   oo   ) ',
  '  `------´  ',
]

export function WelcomeV2() {
  return (
    <Box flexDirection="column" paddingX={1}>
      <Text>
        <Text color="claude">{WELCOME_TITLE} </Text>
        <Text dimColor>v{MACRO.VERSION} </Text>
      </Text>
      <Box marginTop={1} flexDirection="column">
        {CAPYBARA_ART.map((line, i) => (
          <Text key={i} color={i >= 2 ? 'clawd_body' : undefined}>
            {line}
          </Text>
        ))}
      <Box marginTop={1}>
        <Text dimColor>伙伴 {MASCOT_NAME} · 水豚</Text>
      </Box>
      </Box>
    </Box>
  )
}
