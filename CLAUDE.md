# PLCnext PLC 逻辑转换项目 — Claude 规则（CLAUDE.md）

## 项目背景

本项目的目标是将西门子（Siemens TIA Portal）各种格式的 PLC 控制逻辑——LAD/FBD（梯形图/功能块图，XML 导出）、SCL（结构化控制语言）、SFC（顺序功能图）、IL/AWL（指令列表）、AML（AutomationML 工程数据交换格式）——转换为符合 IEC 61131-3 标准的 Structured Text（ST），以便导入菲尼克斯电气（Phoenix Contact）PLCnext Engineer 平台；部分场景还需要直接生成 PLCnext Engineer 的原生梯形图工程文件（NOLD/IEC 61131-10 LD XML 格式）。

无论是**生成**新的 ST/NOLD 代码、**转换**已有的西门子源文件，还是**审查**别人写的 ST 代码，都必须遵守本文件列出的规则。完整的原始知识库位于本文件所在目录的上一级（PLC 项目根目录）：

```
../资料_菲尼克斯/KnowledgeBase/
```

本文件是知识库的精炼行动准则，覆盖了绝大多数场景；只有当遇到本文件未覆盖的边缘情况时，才需要去读取对应的原始 `.md` 文件获取更多细节（文末有精确的文件指引）。

---

## 一、PLCnext ST 硬性约束（适用于所有转换，来自 `ALL_plcnext_constraints.md`）

以下规则对**任何**生成的 ST 代码都必须遵守，无论源格式是什么：

1. **变量声明段**：只能使用 `VAR_INPUT`、`VAR_OUTPUT`、`VAR_IN_OUT`、`VAR`、`VAR_GLOBAL`、`VAR_CONSTANT`、`VAR_RETAIN`、`VAR_PERSISTENT`。
2. **功能块实例必须先声明**：所有 FB 实例（`TON`、`CTU`、`R_TRIG` 等）必须在 `VAR` 段声明为具名实例后才能调用。**禁止匿名实例调用**，例如 `TON(IN:=x, PT:=T#1S).Q` 是非法写法。
3. **禁止 GOTO / JMP / label**：STEP 7 风格的 `JMP label; label: NOP;` 一律禁止，必须改写为结构化的 `IF`/`CASE`/`FOR`/`WHILE`。
4. **定时器（TON/TOF/TP）调用规则**：
   - 每个扫描周期都必须调用一次功能块实例（不能只在条件成立时调用一次）；
   - `Q`/`ET` 等输出在**调用之后**才更新，读取输出前必须先完成调用语句。
5. **字符串函数**（与源语言函数名基本一致）：`LEN(s)`、`CONCAT(s1,s2)`、`LEFT(s,n)`、`RIGHT(s,n)`、`MID(s,len,pos)`（`pos` 从 1 开始）、`FIND(s1,s2)`（未找到返回 0）、`REPLACE(s1,s2,len,pos)`、`DELETE(s,len,pos)`、`INSERT(s1,s2,pos)`。
6. **类型转换函数命名规则固定为** `源类型_TO_目标类型`，例如：`INT_TO_DINT`、`DINT_TO_REAL`、`REAL_TO_INT`（截断）、`INT_TO_WORD`、`WORD_TO_INT`、`DINT_TO_DWORD`、`DWORD_TO_DINT`、`BCD_TO_INT`、`INT_TO_BCD`、`INT_TO_STRING`、`REAL_TO_STRING`、`STRING_TO_INT`。
7. **数组**：声明为 `ARRAY [下限..上限] OF 类型`，多维数组用逗号分隔下标，如 `ARRAY [1..3, 1..3] OF REAL`，访问用 `mat[1,2]`。
8. **结构体（STRUCT）替代西门子 DB**：
   ```st
   TYPE T_MotorData :
   STRUCT
       Speed   : REAL;
       Running : BOOL;
   END_STRUCT
   END_TYPE
   ```
   整体结构体赋值（`motor2 := motor1;`）合法，与 SCL 相同。
9. **全局变量（GVL）**：
   - 在全局变量列表中用 `VAR_GLOBAL` / `VAR_GLOBAL RETAIN` 声明；
   - POU 中访问全局变量必须加 `GVL.` 前缀，例如 `GVL.g_Counter := GVL.g_Counter + 1;`；
   - 全局变量可在声明时直接初始化，包括结构体成员初始化：`udtFlashLogic : UDT_FLASH_LOGIC := (tTimeOnNorm := T#1S, tTimeOffNorm := T#1S);`。
10. **位运算符**：`AND`、`OR`、`XOR`、`NOT` 为运算符；移位/循环移位为函数：`SHL(x,n)`、`SHR(x,n)`、`ROL(x,n)`、`ROR(x,n)`。
11. **标准数学函数**（函数名与源语言基本一致，直接调用即可）：`ABS`、`SQRT`、`SQR`、`EXPT(x,y)`、`LN`、`LOG10`、`TRUNC`（REAL→DINT 截断）、`SIN`/`COS`/`TAN`/`ASIN`/`ACOS`/`ATAN`（弧度制）。
12. **选择/限幅函数**：`SEL(g, in0, in1)`（`g=FALSE` 返回 `in0`，`g=TRUE` 返回 `in1`）、`MAX(a,b)`、`MIN(a,b)`、`LIMIT(mn, in, mx)`。
13. **边沿检测**：必须使用标准 FB `R_TRIG`（上升沿）/`F_TRIG`（下降沿），先声明实例，调用 `fb(CLK := x);`，再读 `fb.Q`。
14. **数据类型与范围**：

    | 类型 | 大小 | 范围 |
    |------|------|------|
    | `BOOL` | 1 bit | TRUE/FALSE |
    | `BYTE` | 8 bit | 0..255 |
    | `WORD` | 16 bit | 0..65535 |
    | `DWORD` | 32 bit | 0..2^32-1 |
    | `SINT` | 8 bit | -128..127 |
    | `USINT` | 8 bit | 0..255 |
    | `INT` | 16 bit | -32768..32767 |
    | `UINT` | 16 bit | 0..65535 |
    | `DINT` | 32 bit | -2^31..2^31-1 |
    | `UDINT` | 32 bit | 0..2^32-1 |
    | `REAL` | 32 bit | IEEE754 单精度 |
    | `LREAL` | 64 bit | IEEE754 双精度 |
    | `STRING` | 可变 | 最大 255 字符 |
    | `CHAR` | 8 bit | ASCII |
    | `TIME` | 32 bit | T#-24d20h31m23s647ms..T#24d20h31m23s647ms |
    | `DATE` | 32 bit | D#1970-01-01..D#2106-02-06 |
    | `TIME_OF_DAY`/`TOD` | 32 bit | 00:00:00..23:59:59.999 |
    | `DATE_AND_TIME`/`DT` | 32 bit | 1970-01-01-00:00:00.. |

15. **常量书写规范**：
    - 十进制 `100`，十六进制 `16#FF`，二进制加下划线分隔 `2#1010_1100`；
    - 带类型前缀：`BYTE#16#FF`、`WORD#16#ABCD`、`DWORD#16#12345678`；
    - 时间常量大写单位：`T#5S`、`T#500MS`、`T#1M30S`、`T#1H30M`、`T#2D`（**注意**：源语言可能写成小写 `T#5s`，转换时统一改为大写 `T#5S`）；
    - 日期/时间常量：`DATE#2026-05-22`、`TOD#12:30:00`、`DT#2026-05-22-12:30:00`。

---

## 二、LAD/FBD（西门子梯形图）→ ST 转换规则

来源：`LAD_fbd_patterns.md`、`LAD_Siemens_to_PLCnext_Mapping.md`。

### 2.1 解析输出结构约定

系统解析 TIA Portal XML 后会得到如下结构化文本，转换时以此为输入：

```
=== Block: <块名> (SW.Blocks.FC/FB/OB) ===
  [Input]/[Output]/[InOut]/[Temp]/[Static] <变量名> : <类型>
  [Network] <网络标题>
    Part[UID]: NO_Contact(var) / NC_Contact(var) / Coil(var) / SetCoil(var) / ResetCoil(var)
                / P_EdgeCoil(var) / N_EdgeCoil(var) / Move(值或变量)
    Call[UID]: <FB类型> Instance=<实例名>
      Param[Input]/[Output] <引脚名> = <值/变量>
    Wire: PowerRail -> x.in / [UID].out -> [UID].in
```

**核心转换原则**：
- 每个 `[Network]` → ST 中一段带 `(* === Network: 标题 === *)` 注释的代码块；
- **串联触点 = AND**，**并联分支（同一 Wire 扇出到多个 `.in`，或汇入同一 OR 门）= OR**；
- `NO_Contact(x)` → `x`；`NC_Contact(x)` → `NOT x`。

### 2.2 变量段映射

| 解析输出段 | ST 声明段 |
|---|---|
| `[Input]` | `VAR_INPUT` |
| `[Output]` | `VAR_OUTPUT` |
| `[InOut]` | `VAR_IN_OUT` |
| `[Temp]` | `VAR`（临时变量） |
| `[Static]` | `VAR`（FB 跨扫描周期保持变量） |

地址命名规则：`I0.0`→`I0_0`，`Q1.3`→`Q1_3`，`M10.0`→`M10_0`（均为 BOOL）；`MW10`→`MW10`（INT/WORD）；`MD20`→`MD20`（DWORD/DINT/REAL）；若原程序有符号表，优先使用符号名。

### 2.3 常用元素转换模式速查表

| LAD 结构 | ST 写法 |
|---|---|
| 串联常开触点（AND） | `out := a AND b;` |
| 串联常闭触点（AND NOT） | `out := a AND NOT faultBit;` |
| 并联触点（OR） | `out := a OR b;` |
| 启动/停止自保持 | `motorOn := (startBtn OR motorOn) AND NOT stopBtn;` |
| 置位线圈 SetCoil | `IF cond THEN x := TRUE; END_IF;` |
| 复位线圈 ResetCoil | `IF cond THEN x := FALSE; END_IF;` |
| 上升沿（P_EdgeCoil / R_TRIG） | 声明 `fbRTrig : R_TRIG;` → `fbRTrig(CLK := pulse); edge := fbRTrig.Q;` |
| 下降沿（N_EdgeCoil / F_TRIG） | 同上，改用 `F_TRIG` |
| TON 定时器 | `fbTimer(IN := start, PT := T#5S); q := fbTimer.Q; et := fbTimer.ET;` |
| TOF 断电延时 | 同 TON，实例类型改 `TOF` |
| TP 脉冲定时器 | 同 TON，实例类型改 `TP`（每次上升沿产生固定宽度脉冲，不受输入长短影响） |
| CTU 加计数器 | `fbCounter(CU:=pulse, R:=reset, PV:=100); q:=fbCounter.Q; cv:=fbCounter.CV;` |
| CTD 减计数器 | `fbDownCounter(CD:=pulse, LD:=load, PV:=50); q:=…Q; cv:=…CV;` |
| CTUD 加减计数器 | `fbBiCounter(CU:=,CD:=,R:=,LD:=,PV:=); qu:=…QU; qd:=…QD; cv:=…CV;` |
| MOVE（有 EN 条件） | `IF enableCond THEN dest := src; END_IF;` |
| MOVE（无 EN，DisabledENO） | 直接 `dest := src;` |
| 比较块 CmpXxx | `CmpEqual→=`，`CmpNotEqual→<>`，`CmpGreater→>`，`CmpLess→<`，`CmpGreaterOrEqual→>=`，`CmpLessOrEqual→<=` |
| 算术块 Add/Sub/Mul/Div/Mod | `out := in1 + in2;` 等；`Mod→MOD` |
| SEL/MAX/MIN/LIMIT | 直接映射为同名 ST 函数 |
| R_TRIG/F_TRIG 调用块 | 同边沿检测 |

### 2.4 复杂网络分析步骤（务必按此顺序进行）

1. 从 `PowerRail` 开始沿 `Wire` 追踪信号流向；
2. 识别分支：多线共同发自同一点 = OR；多线汇入同一点之前 = AND；
3. 识别元件语义：`NO_Contact`=读变量，`NC_Contact`=读变量取反，`Coil`=赋值，`SetCoil`/`ResetCoil`=条件置位/复位，`Call`=FB 实例调用（需在 VAR 段声明）；
4. 构建布尔表达式：串联 AND、并联 OR、常闭 NOT，必要时加括号（`A OR B AND C` 等价于 `A OR (B AND C)`，容易踩坑）；
5. 功能块要点先在 VAR 段声明实例，再生成调用语句。

### 2.5 程序结构生成规则

- `SW.Blocks.FC`（Function）→ `FUNCTION FC_名称 : 返回类型 ... FC_名称 := 返回值; END_FUNCTION`
- `SW.Blocks.FB`（Function Block）→ `FUNCTION_BLOCK FB_名称 ... END_FUNCTION_BLOCK`
- `SW.Blocks.OB`（Organization Block）→ `PROGRAM PLC_PRG ... END_PROGRAM`

### 2.6 LAD → ST 常见陷阱清单（必须逐条检查）

1. FB 实例**不能匿名**调用，必须先在 `VAR` 段声明；
2. 同类型多个 FB 实例必须分别命名（如 `fbTimer1`、`fbTimer2`），不能共用一个实例；
3. `VAR_OUTPUT` 变量直接赋值即可，无需额外处理；
4. 注意运算符优先级，`AND` 优先级高于 `OR`，混合逻辑要加括号明确语义；
5. `SetCoil` 和 `ResetCoil` 作用于同一变量时，分别用两个独立的 `IF` 块实现（不要合并成一个 `IF-ELSE`，因为 Set/Reset 各有自己的触发条件）；
6. 接地线（GroundCon）在转换时直接忽略；
7. ST 中**不使用 ENO**：功能块调用直接写完整参数列表，不生成 ENO 相关逻辑；
8. `Static` 段（FB 内跨扫描周期保持变量）→ PLCnext `VAR`；`Temp`（临时变量）也 → `VAR`，但语义上是每次调用清零的临时量；
9. OR 门（`Part Name="O"`）本身**不是变量**，只是逻辑合并节点，直接翻译为 `OR` 运算符，不需要声明。

### 2.7 TIA Portal FlgNet XML 关键结构（用于从原始 XML 而非解析文本做转换）

- 每个网络对应一个 `SW.Blocks.CompileUnit`，逻辑在 `AttributeList/NetworkSource/FlgNet` 内；
- `<Parts>` 中混合列出变量引用 `<Access>` 和元件 `<Part>`；`<Wires>` 描述连接关系；
- 三种连接元素：`<Powerrail/>`（电源轨起点，无 UId）、`<IdentCon UId="X"/>`（引用 Access 变量）、`<NameCon UId="X" Name="pin"/>`（引用具名引脚，`in`/`out`/`operand`）；
- 常开触点：`<Part Name="Contact"/>`；常闭触点：同上但含 `<Negated Name="operand"/>` 子元素；
- OR 门：`<Part Name="O" UId="n"><TemplateValue Name="Card" Type="Cardinality">N</TemplateValue></Part>`，N 路输入 `in1..inN` 汇入 `out`；
- **Wire 扇出（FAN-OUT）**：一根 Wire 同时连接到多个下游元件的 `.in`，代表并联分支起点，最终这些分支会汇入 OR 门；
- MOVE：`Move.en`=使能（来自触点链输出），`Move.in`=源值，`Move.out1`=目标变量；`DisabledENO="true"` 表示无条件直接赋值。

### 2.8 LAD XML → PLCnext 原生 NOLD（IEC 61131-10 LD）XML 直接映射

当任务要求**直接生成 PLCnext Engineer 工程文件**（而非 ST 文本）时，必须遵循 `LAD_Siemens_to_PLCnext_Mapping.md` 中的精确规则，这是极易出错的领域（错误会导致 PLCnext Engineer 报"未连接"）。核心要点：

**文件结构映射**：`<Document>`→`<Project xmlns="www.iec.ch/public/TC65SC65BWG7TF10">`；`SW.Blocks.FB/FC/OB`→`Types/GlobalNamespace/FunctionBlock` / `Function` / `Program`。

**数据类型映射**（西门子 Datatype → PLCnext TypeName）：`Bool→BOOL`、`Int→INT`、`DInt→DINT`、`UInt→UINT`、`UDInt→UDINT`、`Real→REAL`、`LReal→LREAL`、`Word→WORD`、`DWord→DWORD`、`Byte→BYTE`、`String→STRING`、`Time→TIME`、`Date→DATE`、`TOD/Time_Of_Day→TIME_OF_DAY`、`DTL/Date_And_Time→DATE_AND_TIME`、`Char→CHAR`。

**networkId 分配规则**：每个 CompileUnit（网络序号 k，从 1 开始）对应两个 Rung——注释 Rung 的 `networkId = 2k`（偶数），逻辑 Rung 内所有元件的 `networkId = 2k-1`（奇数）。

**三套连接 ID 体系（必须严格区分，这是最常见的"未连接"报错根源）**：
- **体系 A**（Contact/Coil/DataSource/DataSink 等普通 LdObject/FbdObject）：`connectionPointOutId = globalId 数字后缀 N × 10000 + 1`。
- **体系 B**（LeftPowerRail 特例）：自身 XML 属性 `connectionPointOutId` 固定写 `"0"`（仅占位），**下游引用时**必须用 `linkInformation.localId × 10000 + 1`，其中 `localId = LeftPowerRail 的 globalId 数字后缀 N - 1`。绝不能让下游直接引用 `"0"`。
- **体系 C**（Block 参数，如 MOVE/ADD 等 FBD 功能块的 InputVariable/OutputVariable）：`localId = Block 的 globalId 数字后缀(BLK_N) + priority`（EN 的 priority=1，ENO=2，IN=3，数据输出=4…）；数据输出的 `connectionPointOutId = localId × 10000 + 1`；**ENO 输出固定为 `"0"`，不参与下游连接**，下游应引用数据输出参数（如 MOVE 的第 4 个参数）而非 ENO。

**OR 门（并联分支）的表达方式**：PLCnext 中 OR **不是独立元件**，而是让下游元件的 `<ConnectionPointIn>` 中放入多个 `<Connection refConnectionPointOutId="…">`（每个并联支路一个），下方支路加 `<RelPosition x="-1" y="{正偏移}"/>` 折线坐标，上方支路加负偏移或不加。

**SR 触发器（Sr/RS/SR）**：不映射为单个 FbdObject，而是**拆分为一个 Rung 内的双分支**：置位链（y=0 行）末端接 `SetCoil`，复位链（y=4 行）末端接 `ResetCoil`，两者共享同一个 `operand` 目标变量；`RightPowerRail` 需要同时引用 SetCoil 和 ResetCoil 两个输出。

**跳沿触点**：西门子 `PContact`（正跳沿，Powerrail 连接端口名是 `"pre"` 而非 `"in"`）→ PLCnext `Contact` 加 `positiveEdge="true"`；`NContact`（负跳沿）→ 加 `negativeEdge="true"`。

**功率流取反（`Part Name="Not"`）**：映射为 FBD `NOT` 功能块，EN 和 IN 两个输入都引用同一个上游信号，下游引用其 **OUT 参数**（而非 ENO）。

**多层变量名**（结构体成员访问，多个 `<Component>` 元素）：用 `.` 连接各级 `Component.Name`，如 `Pulse.Reset_Pls`。

**Block typeName 映射表**：`Move→MOVE`、`Add→ADD`、`Sub→SUB`、`Mul→MUL`、`Div→DIV`、`Mod→MOD`、`Ge/GE→GE`、`Gt/GT→GT`、`Le/LE→LE`、`Lt/LT→LT`、`Eq/EQ→EQ`、`Ne/NE→NE`、`And→AND`、`Or→OR`、`Xor→XOR`、`Not→NOT`、`Shl/Shr→SHL/SHR`、`Rol/Ror→ROL/ROR`，用户自定义 FB 保持原类型名。

**其他必须遵守的细节**：`executionOrder` 从 2 开始按偶数递增；`globalId` 格式为 `ID_{块名}_{工作表名}_{递增序号}`，全局计数器从 2 开始且必须唯一；空 `<NetworkSource />` 的 CompileUnit 直接跳过不生成 Rung；若 FlgNet 中出现 `<StatementList>`（内嵌 SCL），当前 NOLD 映射规则不适用，需要走 SCL→ST 路径；多输出 MOVE（`Card>1`）要为每个输出生成独立的 `OutputVariable`（priority 依次递增）和 `DataSink`；全局变量（`GlobalVariable` Scope）在 PLCnext 中以 `{DB_NAME}.{VAR_NAME}` 引用。

> 这部分规则条目极多、极易出错，实际生成 NOLD XML 时应直接对照 `../资料_菲尼克斯/KnowledgeBase/LAD_Siemens_to_PLCnext_Mapping.md` 第 4~13 节逐条核对 ID 计算公式，不要凭记忆推算。

---

## 三、SCL（西门子结构化控制语言）→ ST 转换规则

来源：`SCL_to_st_patterns.md`。

### 3.1 语法差异速查表

| 西门子 SCL | PLCnext ST |
|---|---|
| `VAR_INPUT/VAR_OUTPUT/VAR` | 相同，但删除所有 S7 专有修饰词 |
| `S_ODT`（S5 定时器） | 改为 `TON` FB 实例 |
| `C#` 计数器引用 | 改为 `CTU`/`CTD` FB 实例 |
| `T#5s`（小写单位） | `T#5S`（统一大写） |
| `#局部变量`（带 `#` 前缀） | 直接用变量名，去掉 `#` |
| `"全局DB".成员` | `GVL.成员` 或结构体实例 `.成员` |
| `REGION … END_REGION` | 改为注释 `(* === 区域名 === *)` |
| `:= ENO;` | 直接省略，ST 不使用 ENO |
| `FC_Name(参数 := 值)` | 相同 |
| `ARRAY[1..10] OF INT` | 相同（注意加空格 `ARRAY [1..10]`） |

### 3.2 关键转换点

- **西门子命名参数调用 → PLCnext 位置/命名参数调用**：西门子常写 `#result := SQRT(IN := #value);` 之类带 `IN :=` 具名参数；PLCnext 中很多标准函数直接用位置参数即可，如 `result := SQRT(value);`。同理适用于 `ABS`、`SQR`、`EXPT(IN1,IN2)`、`LN`、`LOG10`、`SIN/COS/TAN`、`SHL(IN,N)`→`SHL(bDataIn, iShiftBits)`、`SHR`、`ROL`、`ROR`、`BCD_TO_INT`、`INT_TO_BCD`、`TRUNC`。
- **ROUND 无直接对应内置函数**时，用 `DINT_TO_INT(ROUND(rValue))` 或按需转换。
- **DB（数据块）→ GVL 全局变量列表**：西门子 `DATA_BLOCK "DB_xxx" ... VAR ... END_VAR ... BEGIN 初始化赋值 ... END_DATA_BLOCK` 整体转换为 PLCnext 的 `VAR_GLOBAL`（非保持）+ `VAR_GLOBAL RETAIN`（保持）两段，并将 `BEGIN...END` 里的初始化赋值语句改写为声明处的 `:= (...)` 结构体初始化。
- **CASE 语句**：语法与 ST 标准一致，支持区间 `10..15:` 与多值 `2, 3:` 分支。
- **FOR 循环**：语法基本相同，`TO` 后为闭区间上限。
- **字符串拼接**：SCL 里的 `'Unknown state: ' + INT_TO_STRING(iState)` 这种 `+` 拼接写法在 PLCnext ST 中**必须改写为 `CONCAT(...)`**，`+` 不能用于字符串拼接。
- **删除西门子专有元素**：`ORGANIZATION_BLOCK`（改 `PROGRAM`）、`BLOCK_TITLE`/`AUTHOR`/`VERSION`（转为注释保留）、`FB_Name.StaticVar`（改局部 `VAR` 声明）、`{InstructionName}` 编译指令（删除）、`{attribute 'S7_shortcut' := '...'}` 等属性（删除）、`IF EN_I THEN … END_IF` 的 ENO 结构（直接展开内部逻辑，去掉判断本身）。

---

## 四、SFC（顺序功能图）→ ST 转换规则

来源：`SFC_to_st_patterns.md`。**统一策略：枚举状态机 + CASE 语句**，不使用 PLCnext 的图形化 SFC/图表功能，全部用 ST 文本状态机表达。

### 4.1 转换步骤

1. 每个 SFC 步骤（Step）→ 一个枚举值（`TYPE E_State : (S0_Init, S1_Running, ...); END_TYPE`）；
2. 每个步骤的动作 → 对应 `CASE` 分支中的代码；
3. 每个转移条件（Transition）→ 分支末尾的 `IF cond THEN eState := 下一步; END_IF;`；
4. 并行分支 → 用独立 `BOOL` 标志位表示各分支激活状态，或用嵌套子状态机表示。

### 4.2 标准状态机骨架

```st
TYPE E_State : (S0_Init, S1_Running, S2_Stop); END_TYPE

PROGRAM PLC_PRG
VAR
    eState : E_State := S0_Init;
END_VAR

CASE eState OF
    S0_Init:
        (* 动作 *)
        IF startCond THEN eState := S1_Running; END_IF;
    S1_Running:
        (* 动作 *)
        IF stopCond THEN eState := S2_Stop; END_IF;
    S2_Stop:
        (* 动作 *)
        eState := S0_Init;  (* 自动转移用 TRUE 条件 *)
ELSE
    eState := S0_Init;      (* 容错兜底分支，必须保留 *)
END_CASE;
END_PROGRAM
```

### 4.3 动作限定符（Action Qualifier）转 ST 实现方式

| 限定符 | 含义 | ST 实现 |
|---|---|---|
| N（非存储） | 步骤激活期间持续执行 | 直接写在 CASE 分支内 |
| S（置位） | 步骤激活时置位 | `variable := TRUE;` |
| R（复位） | 步骤激活时复位 | `variable := FALSE;` |
| P（脉冲） | 进入步骤时产生单周期脉冲 | 用 `R_TRIG` 检测进入边沿 |
| L（时间限制） | 限时执行，超时强制离开 | 用 `TON` 定时，`Q` 到达即强制转移 |
| D（时间延迟） | 延迟后才执行动作 | 进入步骤即启动 `TON`，`Q` 到达后再执行动作 |
| SD（存储+延迟） | 存储激活并延迟执行 | `BOOL` 标志 + `TON` 组合 |
| DS（延迟+存储） | 延迟后存储动作结果 | `TON` 到达后 `variable := TRUE;` |

### 4.4 其他必须支持的模式

- **并行分叉/汇合**：分叉时同时把多个分支标志位置 TRUE；汇合条件为**所有**分支的 `xxx_Done` 同时为真才切换到下一步，并把分支标志位复位。
- **选择分叉**：在同一 CASE 分支内用 `IF/ELSIF/ELSE` 根据条件选择不同的下一状态。
- **嵌套/子状态机**：主状态机某个分支内嵌一个独立的 `eSub : E_SubState` 状态机，进入主状态时要重置子状态初值。
- **带超时的转移**：分支内同时判断正常条件与定时器 `Q`（超时）两条转移路径，用 `ELSIF` 表达优先级。
- **带确认的转移（去抖）**：用一个计数器变量累加满足条件的周期数，达到阈值（如 3）才真正转移，条件中断则计数器清零。

---

## 五、IL/AWL（西门子指令列表）→ ST 转换规则

来源：`IL_instruction_mapping.md`。IL 是基于累加器（Accumulator）的低级语言，转换核心思路：识别由 `=`/`S`/`R` 等输出指令划分的逻辑块，把连续的 `L/T/A/AN/O/ON` 序列翻译成一条布尔/数值表达式，跳转指令一律改写为结构化控制流。

### 5.1 位逻辑指令映射

| IL 指令 | ST 等价 |
|---|---|
| `A M0.0` | `... AND M0_0` |
| `AN M0.1` | `... AND NOT M0_1` |
| `O I0.0` | `... OR I0_0` |
| `ON I0.1` | `... OR NOT I0_1` |
| `= Q0.0` | `Q0_0 := <表达式>;` |
| `S Q0.0` | `IF <expr> THEN Q0_0 := TRUE; END_IF;` |
| `R Q0.0` | `IF <expr> THEN Q0_0 := FALSE; END_IF;` |

串并联示例：`A I0.0 / A I0.1 / O / A I0.2 / A I0.3 / = Q0.0` → `Q0_0 := (I0_0 AND I0_1) OR (I0_2 AND I0_3);`

### 5.2 装载/传送、比较、运算指令

- `L MW10 / T MW12` → `MW12 := MW10;`
- 比较：`L a / L b / >I / = M` → `M := a > b;`（`>I/<I/==I/<>I/>=I/<=I` 用于整数；`>R/<R/==R/<>R/>=R/<=R` 用于实数，直接映射为对应比较运算符）
- 算术：`+I/-I/*I//I` → `+ - * /`（整数）；`+R/-R/*R//R` → `+ - * /`（实数，`*I` 结果可能需要提升为 `DINT`，注意溢出）
- 字/位运算：`UW→AND`、`OW→OR`、`XOW→XOR`、`NEGW→NOT`；`SLW n→SHL(x,n)`、`SRW n→SHR(x,n)`；`RLD n→ROL(x,n)`、`RRD n→ROR(x,n)`
- 数学函数：`ABS/SQRT/SIN/COS/TAN/LN/EXP` 直接映射为同名 ST 函数
- 类型转换：`ITD→INT_TO_DINT`、`DTR→DINT_TO_REAL`、`TRUNC→TRUNC`、`BTI→BCD_TO_INT`、`ITB→INT_TO_BCD`

### 5.3 调用、跳转、计数器、定时器

- FB/FC 调用：`CALL TON_DB, DB1 / IN:=M0.0 / PT:=T#5S` → 先声明 `fbTon: TON;`，再 `fbTon(IN := M0_0, PT := T#5S);`
- 条件跳转：`A M0.0 / JCN SKIP / (代码) / SKIP: NOP 0` → `IF M0_0 THEN (代码) END_IF;`
- 无条件跳转 `JU LABEL`：应避免直接翻译，**改写为结构化控制**；仅在循环逻辑复杂时才考虑用 `FOR`/`WHILE` 表达。
- 计数器：`L C1`（读当前值）→ `iVal := counter1.CV;`；配合 `S C1` → 改用 `CTU` FB：`fbCounter(CU:=pulse, R:=reset, PV:=100); iVal:=fbCounter.CV; done:=fbCounter.Q;`
- 定时器：`L T1`（读经过时间）→ `iElapsed := timer1.ET;`；`A T1`（测试状态）→ `bDone := timer1.Q;`；配合改用 `TON` FB。

### 5.4 地址命名规则

| 西门子地址 | 变量名 |
|---|---|
| `I0.0` | `I0_0` |
| `Q0.0` | `Q0_0` |
| `M0.0` | `M0_0` |
| `MW10` | `MW10` |
| `MD20` | `MD20` |
| `DB1.DBW0` | `DB1_DBW0` |

若原程序附带符号表，**优先使用符号名**而非地址名。

---

## 六、AML（AutomationML）→ ST 转换规则

来源：`AML_to_st_patterns.md`。AML 是基于 XML 的工厂/设备描述格式，转换时重点提取三类信息：

1. **功能块定义**：来自 `InternalElement`（类型由 `RefBaseSystemUnitPath` 确定）→ 生成 `TYPE T_xxx : STRUCT ... END_STRUCT END_TYPE`，设备属性（`Attribute`）成为结构体字段；
2. **变量/接口**：来自 `ExternalInterface` 和 `Attribute`；
3. **连接关系**：来自 `InternalLink`（`RefPartnerSideA`/`RefPartnerSideB`）→ 直接映射为一条赋值语句，如 `Drive_01.SpeedRef := Motor_01.Speed;`。

**层次结构处理**：每个顶层 `InternalElement` → 独立的 `FUNCTION_BLOCK` 或 `PROGRAM` 段；嵌套的 `InternalElement` → `VAR` 段内嵌套的 `STRUCT` 实例。典型输出结构：先生成所有 `TYPE ... END_TYPE` 类型定义，再在 `PROGRAM PLC_PRG` 中声明各设备实例变量，最后用连接产生的赋值语句串联信号流。

---

## 七、常见陷阱与典型案例（跨格式通用）

以下摘自 `EXAMPLE_conversions.md` 与 `EXAMPLE_conversions_LADxml.md` 中最具代表性的几个案例，遇到类似结构时直接参考：

### 7.1 `#` 前缀与命名参数要去掉（SCL → ST）

SCL 中 `#timerOff(IN := #Running, PT := T#3S);` 转换后应写成 `timerOff(IN := Running, PT := T#3S);`——去掉所有 `#` 局部变量前缀，FB 实例声明保持不变（`timerOff : TOF;`），函数块结尾要加 `END_FUNCTION_BLOCK`。

### 7.2 字符串 `+` 拼接必须改写为 `CONCAT`

SCL 里 `#sStatus := 'Unknown state: ' + INT_TO_STRING(#iState);` **不能**直接照抄 `+` 运算符，必须改为：
```st
sStatus := CONCAT('Unknown state: ', INT_TO_STRING(iState));
```

### 7.3 IL 串并联逻辑要合并为一条布尔表达式

一段 `A/A/O/A/A/=` 组合的 IL 代码，本质是 `(A AND B) OR (C AND D)`，绝不能逐条翻译成嵌套 `IF`，而应直接写成一条赋值：`Q0_0 := (I0_0 AND I0_1) OR (I0_2 AND I0_3);`

### 7.4 Fan-out（扇出）之后跟 OR 门 = 并联分支，不要漏判

解析输出中出现 `Wire: ... .out → A.in, B.in [FAN-OUT→parallel]`，说明这是并联分支的起点，后续若接到 OR 门，最终表达式要用括号正确表达优先级，例如：
```st
Temp5 := Temp1 AND (NOT Temp2 OR In1) AND Temp3 AND NOT Temp4;
```
即使其中某个子表达式在数学上可以化简（如 `In1 AND (NOT In2 OR In1) = In1`），**也建议保留原始结构**而不做化简，以便与原始 LAD 图对照维护，除非用户明确要求化简。

### 7.5 LAD 网络中 MOVE 的 EN 条件不能丢

```
Part[21]: NO_Contact(enableMove)
Part[30]: Move(sourceVal)
Wire: [21].out -> [30].EN
```
必须翻译为带条件的赋值，而不是无条件赋值：
```st
IF enableMove THEN
    destVar := sourceVal;
END_IF;
```
只有当 MOVE 标注 `DisabledENO="true"`（无使能触点）时才直接写 `destVar := sourceVal;`。

### 7.6 SFC 转 ST 必须保留 `ELSE` 容错分支

任何由 SFC 转换来的 `CASE eState OF ... END_CASE;` 结构都必须带一个 `ELSE eState := S0_Init;` 兜底分支，防止枚举变量出现未定义状态时程序卡死。

### 7.7 PLCnext NOLD XML 的三套连接 ID 绝不能混用

生成原生 LAD XML 工程文件时，最常见的错误是把 `LeftPowerRail` 的 `connectionPointOutId="0"`（仅为 XML 占位属性）直接当作下游引用 ID 使用，导致 PLCnext Engineer 报"未连接"。正确做法始终是 `(N-1) × 10000 + 1`（`N` = LeftPowerRail 的 globalId 数字后缀）。同理，Block 的 ENO 输出也固定是 `"0"`，下游应该引用其**数据输出参数**的 `localId × 10000 + 1`，而不是 ENO。

---

## 八、进一步查阅指引

本文件已覆盖知识库中绝大多数会被反复用到的规则。如果遇到以下情况，请直接读取知识库中对应的原始文件获取完整细节，不要凭猜测生成代码：

| 场景 | 对应文件 |
|---|---|
| 需要更多 PLCnext ST 通用语法/库函数细节 | `../资料_菲尼克斯/KnowledgeBase/ALL_plcnext_constraints.md` |
| AML 设备描述转换的更多细节 | `../资料_菲尼克斯/KnowledgeBase/AML_to_st_patterns.md` |
| 需要看更多完整端到端 ST 转换示例 | `../资料_菲尼克斯/KnowledgeBase/EXAMPLE_conversions.md` |
| 需要看更多完整 LAD XML → ST 转换示例（含原始 TIA XML 片段） | `../资料_菲尼克斯/KnowledgeBase/EXAMPLE_conversions_LADxml.md` |
| IL/AWL 指令的更多边缘情况 | `../资料_菲尼克斯/KnowledgeBase/IL_instruction_mapping.md` |
| 直接生成 PLCnext 原生 NOLD/IEC 61131-10 LD XML 工程文件（坐标、globalId、connection ID 精确规则） | `../资料_菲尼克斯/KnowledgeBase/LAD_Siemens_to_PLCnext_Mapping.md` |
| LAD/FBD 解析输出格式与更多元件转换模式 | `../资料_菲尼克斯/KnowledgeBase/LAD_fbd_patterns.md` |
| SCL 语法差异的更多细节 | `../资料_菲尼克斯/KnowledgeBase/SCL_to_st_patterns.md` |
| SFC 状态机转换的更多模式 | `../资料_菲尼克斯/KnowledgeBase/SFC_to_st_patterns.md` |
