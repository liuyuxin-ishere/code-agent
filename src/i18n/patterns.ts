/** 动态 UI 文案正则替换（按顺序依次应用） */
export const PATTERN_REPLACEMENTS: Array<[RegExp, string]> = [
  // 技能 / 工具
  [/^Skill\((.+)\)$/, '技能（$1）'],
  [/Successfully loaded skill/, '技能加载成功'],
  [/^Initializing…$/, '初始化中…'],
  [/^Done$/, '完成'],
  [/(\d+) tools? allowed/, '$1 个工具已授权'],
  [/(\d+) tool allowed/, '$1 个工具已授权'],
  [/\+(\d+) more tool uses?/, '还有 $1 个工具调用'],
  [/\+(\d+) more tool use/, '还有 $1 个工具调用'],

  // Spinner / 状态行
  [/^Working…$/, '工作中…'],
  [/^Idle$/, '空闲'],
  [/^Using (.+)…$/, '正在使用 $1…'],
  [/esc to interrupt/, 'Esc 中断'],
  [/(\d+) tokens/, '$1 个 token'],
  [/\((thinking)\)/, '（思考中）'],
  [/\bthinking\b/, '思考中'],

  // 快捷键提示
  [/\(ctrl\+o to expand\)/gi, '（Ctrl+O 展开）'],
  [/ctrl\+o to expand/gi, 'Ctrl+O 展开'],
  [/\(([^)]+) to expand\)/, '（$1 展开）'],
  [/([^)]+) to expand/, '$1 展开'],
  [/ to expand/, ' 展开'],
  [/ to interrupt/, ' 中断'],
  [/ to cancel/, ' 取消'],
  [/ to confirm/, ' 确认'],
  [/ to collapse/, ' 收起'],
  [/ to select/, ' 选择'],
  [/ to navigate/, ' 导航'],
  [/ to toggle/, ' 切换'],
  [/ to skip/, ' 跳过'],

  // 折叠搜索/读取摘要
  [/^Searching for (\d+) patterns?/, '正在搜索 $1 个模式'],
  [/^searching for (\d+) patterns?/, '搜索 $1 个模式'],
  [/^Searched for (\d+) patterns?/, '已搜索 $1 个模式'],
  [/^searched for (\d+) patterns?/, '已搜索 $1 个模式'],
  [/^Reading (\d+) files?/, '正在读取 $1 个文件'],
  [/^reading (\d+) files?/, '读取 $1 个文件'],
  [/^Read (\d+) files?/, '已读取 $1 个文件'],
  [/^read (\d+) files?/, '已读取 $1 个文件'],
  [/^Listing (\d+) directories?/, '正在列出 $1 个目录'],
  [/^listing (\d+) directories?/, '列出 $1 个目录'],
  [/^Listed (\d+) directories?/, '已列出 $1 个目录'],
  [/^listed (\d+) directories?/, '已列出 $1 个目录'],
  [/, searching for (\d+) patterns?/, '，搜索 $1 个模式'],
  [/, reading (\d+) files?/, '，读取 $1 个文件'],
  [/, listing (\d+) directories?/, '，列出 $1 个目录'],
  [/, listing (\d+) directory/, '，列出 $1 个目录'],

  // 常用提示语片段
  [
    /^Tip: Use \/btw to ask a quick side question without interrupting Claude's current work$/,
    '提示：使用 /btw 在不打断当前任务的情况下快速提问',
  ],
  [
    /^Tip: Use \/clear to start fresh when switching topics and free up context$/,
    '提示：切换话题时使用 /clear 清空上下文',
  ],
  [
    /^Use \/btw to ask a quick side question without interrupting Claude's current work$/,
    '使用 /btw 在不打断当前任务的情况下快速提问',
  ],
  [
    /^Use \/clear to start fresh when switching topics and free up context$/,
    '切换话题时使用 /clear 清空上下文',
  ],
  [
    /^Tip: Running multiple Claude sessions\? Use \/color and \/rename to tell them apart at a glance\.$/,
    '提示：同时运行多个会话？使用 /color 和 /rename 便于区分',
  ],
  [
    /^Running multiple Claude sessions\? Use \/color and \/rename to tell them apart at a glance\.$/,
    '同时运行多个会话？使用 /color 和 /rename 便于区分',
  ],
  [
    /^Use git worktrees to run multiple Claude sessions in parallel\.$/,
    '使用 git worktree 并行运行多个会话',
  ],
  [/^Use \/memory to view and manage Claude memory$/, '使用 /memory 查看和管理记忆'],
  [/^Use \/theme to change the color theme$/, '使用 /theme 更改配色主题'],
  [
    /^Hit Enter to queue up additional messages while Claude is working\.$/,
    '助手工作时按 Enter 可排队发送更多消息',
  ],
  [
    /^Send messages to Claude while it works to steer Claude in real-time$/,
    '助手工作时发送消息可实时调整方向',
  ],
  [
    /^Use \/config to change your default permission mode \(including Plan Mode\)$/,
    '使用 /config 更改默认权限模式（含计划模式）',
  ],
  [
    /^Did you know you can drag and drop image files into your terminal\?$/,
    '可将图片文件拖放到终端中',
  ],
  [
    /^Double-tap esc to rewind the conversation to a previous point in time$/,
    '双击 Esc 将对话回退到之前的时间点',
  ],
  [
    /^Double-tap esc to rewind the code and\/or conversation to a previous point in time$/,
    '双击 Esc 将代码和/或对话回退到之前的时间点',
  ],
  [
    /^Run claude --continue or claude --resume to resume a conversation$/,
    '运行 claude --continue 或 claude --resume 恢复对话',
  ],
  [
    /^Name your conversations with \/rename to find them easily in \/resume later$/,
    '用 /rename 命名对话，便于在 /resume 中查找',
  ],
  [
    /^Use \/feedback to help us improve!$/,
    '使用 /feedback 帮助我们改进！',
  ],
  [
    /^Use \/permissions to pre-approve and pre-deny bash, edit, and MCP tools$/,
    '使用 /permissions 预先批准或拒绝 bash、编辑和 MCP 工具',
  ],
  [
    /^Connect Claude to your IDE · \/ide$/,
    '连接 IDE · /ide',
  ],
  [
    /^Run \/install-slack-app to use Claude in Slack$/,
    '运行 /install-slack-app 在 Slack 中使用助手',
  ],
  [
    /^Press Option\+Enter to send a multi-line message$/,
    '按 Option+Enter 发送多行消息',
  ],
  [
    /^Press Shift\+Enter to send a multi-line message$/,
    '按 Shift+Enter 发送多行消息',
  ],
  [
    /^Run \/terminal-setup to enable Option\+Enter for new lines$/,
    '运行 /terminal-setup 启用 Option+Enter 换行',
  ],
  [
    /^Run \/terminal-setup to enable Shift\+Enter for new lines$/,
    '运行 /terminal-setup 启用 Shift+Enter 换行',
  ],

  // 通用前缀（放在完整 Tip 匹配之后）
  [/^Tip: /, '提示：'],
  [/^Next: /, '下一步：'],
]

/** Spinner 动词（英文 -> 中文），用于无法替换整个列表时的回退映射 */
export const SPINNER_VERB_ZH: Record<string, string> = {
  Working: '工作中',
  Thinking: '思考中',
  Processing: '处理中',
  Proofing: '校对中',
  Computing: '计算中',
  Crafting: '编写中',
  Creating: '创建中',
  Considering: '分析中',
  Contemplating: '思索中',
  Brewing: '酝酿中',
  Building: '构建中',
  Calculating: '演算中',
  Channeling: '专注中',
  Composing: '撰写中',
  Cooking: '烹饪中',
  Crunching: '运算中',
  Deliberating: '斟酌中',
  Determining: '判定中',
  Doing: '执行中',
  Doodling: '涂写中',
  Flowing: '流转中',
  Pondering: '沉思中',
  Ruminating: '回味中',
  Simmering: '慢炖中',
  Sketching: '草绘中',
  Spinning: '旋转中',
  Synthesizing: '综合中',
  Tinkering: '调试中',
  Vibing: '感受中',
  Wandering: '漫游中',
  Wrangling: '整理中',
  Clauding: '编码中',
}
