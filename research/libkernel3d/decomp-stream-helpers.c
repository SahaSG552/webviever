//==== 0x8692e0 FUN_008692e0

void FUN_008692e0(longlong param_1,undefined8 param_2,int param_3)

{
  undefined1 uStack_2e;
  undefined1 uStack_2d;
  int iStack_2c;
  
  uStack_2d = 0xb3;
  FUN_00868b50(param_1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&uStack_2d,1);
  uStack_2e = 0xae;
  FUN_00868b50(param_1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&uStack_2e,1);
  iStack_2c = param_3 + 1;
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&iStack_2c,4);
  if (0 < iStack_2c) {
    FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),param_2,(longlong)(iStack_2c * 0xc));
  }
  return;
}


//==== 0x8686c0 FUN_008686c0

void FUN_008686c0(longlong param_1,undefined8 param_2,longlong param_3)

{
  undefined8 uVar1;
  int aiStack_2c [3];
  
  FUN_00867a10(param_1,0xb3);
  FUN_00867a10(param_1,0xae);
  FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),aiStack_2c,4);
  if ((longlong)aiStack_2c[0] != param_3 + 1) {
    uVar1 = FUN_0044fa30(&UNK_00863618,1,&UNK_00868758);
    FUN_00412b50(uVar1);
  }
  FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),param_2,(longlong)(aiStack_2c[0] * 0xc));
  return;
}


//==== 0x869440 FUN_00869440

void FUN_00869440(longlong param_1,undefined8 param_2)

{
  undefined1 auStack_19 [9];
  
  auStack_19[0] = 0xab;
  FUN_00868b50(param_1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),auStack_19,1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),param_2,0x80);
  return;
}


//==== 0x8695d0 FUN_008695d0

undefined8 FUN_008695d0(longlong param_1,undefined8 param_2)

{
  FUN_00867a10(param_1,0xab);
  FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),param_2,0x80);
  return param_2;
}


//==== 0x8678d0 FUN_008678d0

void FUN_008678d0(longlong param_1,longlong param_2)

{
  undefined8 uVar1;
  longlong alStackX_10 [3];
  undefined1 uStack_e;
  undefined1 uStack_d;
  int iStack_c;
  
  alStackX_10[0] = param_2;
  FUN_00413e90(param_2);
  if (alStackX_10[0] == 0) {
    uStack_d = 0xa0;
    FUN_00868b50(param_1);
    FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&uStack_d,1);
  }
  else {
    uStack_e = 0xa3;
    FUN_00868b50(param_1);
    FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&uStack_e,1);
    iStack_c = 0;
    if (alStackX_10[0] != 0) {
      iStack_c = *(int *)(alStackX_10[0] + -4);
    }
    FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),&iStack_c,4);
    if (0 < iStack_c) {
      uVar1 = FUN_004146d0(alStackX_10);
      FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),uVar1,(longlong)(iStack_c * 2));
    }
  }
  FUN_00413cc0(alStackX_10);
  return;
}


//==== 0x8675c0 FUN_008675c0

undefined8 FUN_008675c0(longlong param_1,undefined8 param_2)

{
  undefined4 uVar1;
  undefined8 uVar2;
  int iStack_1c;
  
  uVar1 = FUN_008674d0(param_1);
  if ((char)uVar1 == -0x60) {
    FUN_00413cc0(param_2);
  }
  else if ((char)uVar1 == -0x5d) {
    FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),&iStack_1c,4);
    FUN_00415ed0(param_2,iStack_1c);
    if (0 < iStack_1c) {
      uVar2 = FUN_004146d0(param_2);
      FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),uVar2,(longlong)(iStack_1c * 2));
    }
  }
  else {
    uVar2 = FUN_00869a00(&UNK_00863618,1,0xa5,uVar1);
    FUN_00412b50(uVar2);
  }
  return param_2;
}


//==== 0x867880 FUN_00867880

void FUN_00867880(longlong param_1,undefined4 param_2)

{
  undefined4 auStackX_10 [6];
  undefined1 auStack_19 [9];
  
  auStack_19[0] = 0xa2;
  auStackX_10[0] = param_2;
  FUN_00868b50(param_1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),auStack_19,1);
  FUN_0052d8e0(*(undefined8 *)(param_1 + 0x10),auStackX_10,4);
  return;
}


//==== 0x867580 FUN_00867580

undefined4 FUN_00867580(longlong param_1)

{
  undefined4 auStack_1c [3];
  
  FUN_00867a10(param_1,0xa2);
  FUN_0052d1e0(*(undefined8 *)(param_1 + 0x10),auStack_1c,4);
  return auStack_1c[0];
}


//==== 0x867660 FUN_00867660

void FUN_00867660(undefined8 param_1,char param_2)

{
  if (param_2 == '\0') {
    FUN_008676c0(param_1,0xa5);
  }
  else {
    FUN_008676c0(param_1,0xa4);
  }
  return;
}


//==== 0x867440 FUN_00867440

undefined8 FUN_00867440(void)

{
  undefined4 uVar1;
  undefined8 uVar2;
  
  uVar1 = FUN_008674d0();
  if ((char)uVar1 == -0x5c) {
    uVar2 = 1;
  }
  else if ((char)uVar1 == -0x5b) {
    uVar2 = 0;
  }
  else {
    uVar2 = FUN_00869a00(&UNK_00863618,1,0xa5,uVar1);
    uVar2 = FUN_00412b50(uVar2);
  }
  return uVar2;
}


//==== 0x823590 FUN_00823590

void FUN_00823590(longlong *param_1,undefined4 param_2)

{
  undefined4 auStackX_10 [6];
  
  auStackX_10[0] = param_2;
  (**(code **)(*param_1 + 0x38))(param_1,auStackX_10,4);
  return;
}


//==== 0x8234a0 FUN_008234a0

undefined4 FUN_008234a0(longlong *param_1)

{
  undefined4 auStack_1c [3];
  
  (**(code **)(*param_1 + 0x30))(param_1,auStack_1c,4);
  return auStack_1c[0];
}


