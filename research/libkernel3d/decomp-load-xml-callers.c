//==== 0x13101c9 fn_0x13101c9

/* WARNING: Control flow encountered bad instruction data */

void fn_0x13101c9(void)

{
                    /* WARNING: Bad instruction - Truncating control flow here */
  halt_baddata();
}


//==== 0x1324a80 FUN_01324a80

void FUN_01324a80(longlong *param_1,longlong *param_2)

{
  undefined8 uVar1;
  undefined1 auStack_78 [40];
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined1 *puStack_40;
  longlong lStack_30;
  longlong lStack_28;
  longlong lStack_20;
  
  puStack_40 = auStack_78;
  uStack_48 = 0;
  uStack_50 = 0;
  FUN_0129d620(param_1,param_2);
  FUN_012a70f0(param_1);
  lStack_28 = (**(code **)(*param_2 + 0xb8))(param_2,&UNK_01324c64);
  if (lStack_28 != 0) {
    lStack_20 = FUN_00869900(&UNK_00864f78,1);
    FUN_00800db0(lStack_28,&uStack_48);
    FUN_00415d80(&uStack_50,uStack_48);
    FUN_0052f8a0(*(undefined8 *)(lStack_20 + 0x48),uStack_50);
    FUN_0052b8f0(*(undefined8 *)(lStack_20 + 0x48),0);
    FUN_012a75b0(param_1,lStack_20);
    (**(code **)(*param_1 + 0x88))(param_1);
    FUN_00410610(lStack_20);
  }
  lStack_30 = (**(code **)(*param_2 + 0xb8))(param_2,&UNK_01324c78);
  if (lStack_30 != 0) {
    uVar1 = (**(code **)(*param_1 + 0x10))(param_1);
    FUN_012ad0b0(uVar1,lStack_30);
  }
  FUN_00413cc0(&uStack_50);
  FUN_00413d10(&uStack_48);
  return;
}


