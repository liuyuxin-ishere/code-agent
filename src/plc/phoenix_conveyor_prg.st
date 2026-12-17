PROGRAM PRG_ConveyorBelt
(*
  ============================================================================
  传送带启停控制主程序 - 菲尼克斯 AXC F 2152
  ============================================================================
  功能: 实例化 FB_ConveyorBelt 功能块，并将 Axioline F I/O 映射到 FB 接口。

  I/O 地址说明 (AXC F 2152 + Axioline F):
    本示例假设使用以下模块配置：
      - DI 模块: AXL F DI8/1 DO8/1 1H (或等效 8 通道 DI 模块)
      - DO 模块: AXL F DI8/1 DO8/1 1H (或等效 8 通道 DO 模块)

    输入地址 (%IX):
      %IX0.0  - 启动按钮
      %IX0.1  - 停止按钮
      %IX0.2  - 急停按钮
      %IX0.3  - 过载保护
      %IX0.4  - 运行反馈
      %IX0.5  - 复位按钮

    输出地址 (%QX):
      %QX0.0  - 电机接触器
      %QX0.1  - 运行指示灯
      %QX0.2  - 故障报警灯

  注意:
    1. 实际 I/O 地址取决于 Axioline F 模块在总线上的插槽位置。
    2. 建议在 PC WORX Engineer 中通过 "Process Data" 映射功能将物理 I/O
       地址关联到程序变量，而非直接在代码中使用 AT % 声明。
    3. 以下 AT % 声明仅作为示例，实际项目中请根据模块配置调整。
  ============================================================================
*)

VAR
    (* ---- I/O 变量 (映射到 Axioline F 物理通道) ---- *)
    diStartButton     AT %IX0.0 : BOOL;     (* 启动按钮 *)
    diStopButton      AT %IX0.1 : BOOL;     (* 停止按钮, NC *)
    diEStopButton     AT %IX0.2 : BOOL;     (* 急停按钮, NC *)
    diOverload        AT %IX0.3 : BOOL;     (* 过载保护, NC *)
    diRunFeedback     AT %IX0.4 : BOOL;     (* 运行反馈 *)
    diResetButton     AT %IX0.5 : BOOL;     (* 复位按钮 *)

    doMotorContactor  AT %QX0.0 : BOOL;     (* 电机接触器 *)
    doRunLamp         AT %QX0.1 : BOOL;     (* 运行指示灯 *)
    doFaultLamp       AT %QX0.2 : BOOL;     (* 故障报警灯 *)

    (* ---- 功能块实例 ---- *)
    fbConveyor        : FB_ConveyorBelt;    (* 传送带控制功能块 *)
END_VAR

(* ============================================================================
   主循环: 调用功能块并映射 I/O
   ============================================================================ *)

(* 将物理输入映射到 FB 输入 *)
fbConveyor(
    StartButton     := diStartButton,
    StopButton      := diStopButton,
    EStopButton     := diEStopButton,
    Overload        := diOverload,
    RunFeedback     := diRunFeedback,
    ResetButton     := diResetButton
);

(* 将 FB 输出映射到物理输出 *)
doMotorContactor := fbConveyor.MotorContactor;
doRunLamp        := fbConveyor.RunLamp;
doFaultLamp      := fbConveyor.FaultLamp;

END_PROGRAM
