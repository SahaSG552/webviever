//==== 0x13129c0 FUN_013129c0

void FUN_013129c0(longlong *param_1,longlong param_2)

{
  undefined8 uVar1;
  longlong *plVar2;
  ulonglong uVar3;
  int iVar4;
  undefined1 auStack_a8 [40];
  undefined8 uStack_80;
  undefined8 uStack_78;
  undefined1 *puStack_70;
  longlong lStack_60;
  int iStack_54;
  undefined8 uStack_50;
  longlong lStack_48;
  longlong lStack_40;
  undefined8 uStack_38;
  undefined8 uStack_30;
  undefined8 uStack_28;
  undefined8 uStack_20;
  
  puStack_70 = auStack_a8;
  uStack_78 = 0;
  uStack_80 = 0;
  uStack_50 = 0;
  FUN_0129da20(param_1,param_2);
  FUN_00816b00(param_2,&UNK_013130fc,(int)param_1[0x5f]);
  FUN_00816a30(param_2,&UNK_01313110,param_1[100],0x3ff921fb54442d18);
  FUN_00816400(param_2,&UNK_01313128,*(undefined1 *)((longlong)param_1 + 0x349));
  FUN_00816400(param_2,&UNK_01313140,(char)param_1[0x69]);
  uVar1 = FUN_00814eb0(param_2,&UNK_01313158);
  FUN_008162d0(uVar1,*(undefined1 *)((longlong)param_1 + 0x2fd));
  lStack_40 = FUN_00814a40(*(undefined8 *)(param_2 + 8),&UNK_01313170);
  if (lStack_40 == 0) {
    lStack_40 = param_2;
  }
  FUN_004416f0(&uStack_78,(int)param_1[0x5f]);
  FUN_004152e0(&uStack_80,uStack_78,0);
  FUN_00414ba0(&uStack_50,&UNK_01313188,uStack_80);
  lStack_48 = FUN_00814a40(lStack_40,uStack_50);
  if (lStack_48 == 0) {
    lStack_48 = FUN_00814eb0(lStack_40,uStack_50);
    FUN_00816b90(lStack_48,&UNK_01313198,param_1[2]);
    FUN_00816b90(lStack_48,&UNK_013131ac,param_1[0x56]);
    FUN_00816b00(lStack_48,&UNK_013130fc,(int)param_1[0x5f]);
    FUN_00816b00(lStack_48,&UNK_013131c0,(char)param_1[0x57]);
    FUN_00816b00(lStack_48,&UNK_013131d8,*(undefined1 *)((longlong)param_1 + 0x2fc));
    FUN_00816b00(lStack_48,&UNK_01313158,*(undefined1 *)((longlong)param_1 + 0x2fd));
    FUN_00816c20(lStack_48,&UNK_013131f0,param_1[0x60]);
    if (param_1[0x68] != 0) {
      plVar2 = (longlong *)FUN_00814eb0(lStack_48,&UNK_01313208);
      (**(code **)(*plVar2 + 8))(plVar2,param_1[0x68]);
    }
    FUN_00816dd0(lStack_48,&UNK_0131321c,(int)param_1[0x10],0x1fffffff);
    FUN_00816a30(lStack_48,&UNK_01313230,param_1[99],0x3ff921fb54442d18);
    FUN_00816a30(lStack_48,&UNK_01313244,param_1[0x61],0x3ff921fb54442d18);
    FUN_00816a30(lStack_48,&UNK_0131325c,param_1[0x62],0x3ff921fb54442d18);
    FUN_00816c20(lStack_48,&UNK_01313274,param_1[0x59]);
    FUN_00816c20(lStack_48,&UNK_01313288,param_1[0x5a]);
    FUN_00816c20(lStack_48,&UNK_0131329c,param_1[0x5b]);
    FUN_00816c20(lStack_48,&UNK_013132b0,param_1[0x5c]);
    FUN_00816c20(lStack_48,&UNK_013132c4,param_1[0x5d]);
    FUN_00816c20(lStack_48,&UNK_013132d8,param_1[0x5e]);
    FUN_00816400(lStack_48,&UNK_01313128,*(undefined1 *)((longlong)param_1 + 0x349));
    FUN_013127e0(param_1,((double)param_1[99] - (double)param_1[100]) + (double)param_1[0x65]);
    if (0 < *(longlong *)(param_1[0x58] + 0x10)) {
      uStack_30 = FUN_00814eb0(lStack_48,&UNK_013132ec);
      iVar4 = *(int *)(param_1[0x58] + 0x10);
      iStack_54 = 0;
      if (-1 < iVar4 + -1) {
        do {
          uStack_38 = FUN_00814eb0(uStack_30,&UNK_01313300);
          lStack_60 = param_1[0x58];
          uVar3 = (ulonglong)iStack_54;
          if (*(ulonglong *)(lStack_60 + 0x10) <= uVar3) {
            FUN_0057d730(uVar3,*(ulonglong *)(lStack_60 + 0x10) - 1,lStack_60);
          }
          FUN_0130db20(*(undefined8 *)(*(longlong *)(lStack_60 + 8) + uVar3 * 8),uStack_38);
          iStack_54 = iStack_54 + 1;
          iVar4 = iVar4 + -1;
        } while (iVar4 != 0);
      }
    }
    iVar4 = FUN_012a7400(param_1);
    if (0 < iVar4) {
      uVar1 = FUN_00814eb0(lStack_48,&UNK_01313314);
      uStack_20 = FUN_00815790(uVar1);
      FUN_012a7700(param_1,uStack_20);
      FUN_00410610(uStack_20);
      uVar1 = FUN_00814eb0(lStack_48,&UNK_01313328);
      uStack_28 = FUN_00815790(uVar1);
      uVar1 = (**(code **)(*param_1 + 0x10))(param_1);
      FUN_012ad5f0(uVar1,uStack_28);
      FUN_00410610(uStack_28);
    }
    FUN_013127e0(param_1,((double)param_1[100] - (double)param_1[99]) - (double)param_1[0x65]);
    FUN_00816b00(lStack_48,&UNK_0131333c,(int)param_1[0x66]);
    FUN_00816b00(lStack_48,&UNK_01313354,*(undefined4 *)((longlong)param_1 + 0x334));
    FUN_00816b00(lStack_48,&UNK_01313370,(int)param_1[0x67]);
  }
  FUN_00413d10(&uStack_80);
  FUN_00413cc0(&uStack_78);
  FUN_00413d10(&uStack_50);
  return;
}


//==== 0x130fa20 FUN_0130fa20

void FUN_0130fa20(longlong param_1,longlong param_2)

{
  undefined1 uVar1;
  undefined4 uVar2;
  longlong lVar3;
  undefined8 uVar4;
  undefined8 uStack_28;
  undefined8 auStack_20 [2];
  undefined8 uStack_10;
  
  auStack_20[0] = 0;
  uStack_28 = 0;
  uStack_10 = 0;
  FUN_0129e1a0(param_1);
  FUN_0057fec0(*(longlong *)(param_1 + 0x2c0) + 8);
  FUN_012a70f0(param_1);
  FUN_0129d0f0(param_1,param_2);
  uVar2 = FUN_00815e50(param_2,&UNK_0130fc5c);
  *(undefined4 *)(param_1 + 0x2f8) = uVar2;
  FUN_004416f0(auStack_20,uVar2);
  FUN_004152e0(&uStack_28,auStack_20[0],0);
  FUN_00414ba0(&uStack_10,&UNK_0130fc70,uStack_28);
  lVar3 = FUN_00814a40(param_2,uStack_10);
  if (lVar3 == 0) {
    lVar3 = FUN_00814a40(*(undefined8 *)(param_2 + 8),&UNK_0130fc80);
    if (lVar3 == 0) goto code_r0x0130fbe9;
    lVar3 = FUN_00814a40(lVar3,uStack_10);
    if (lVar3 == 0) goto code_r0x0130fbe9;
  }
  FUN_01310b80(param_1,lVar3,0);
  if (10 < *(int *)(*(longlong *)(param_2 + 8) + 0x68)) {
    uVar2 = FUN_0129be90(param_1);
    uVar2 = FUN_00815850(param_2,&UNK_0130fc98,uVar2);
    FUN_0129a000(param_1,uVar2);
  }
  uVar1 = FUN_00815820(param_2,&UNK_0130fcb0);
  *(undefined1 *)(param_1 + 0x349) = uVar1;
  uVar1 = FUN_00815820(param_2,&UNK_0130fcc8);
  *(undefined1 *)(param_1 + 0x348) = uVar1;
  uVar4 = FUN_00815940(param_2,&UNK_0130fce0,0x3ff921fb54442d18);
  *(undefined8 *)(param_1 + 800) = uVar4;
  lVar3 = FUN_00814a40(param_2,&UNK_0130fcf8);
  if (lVar3 != 0) {
    uVar1 = FUN_00814c00(lVar3);
    *(undefined1 *)(param_1 + 0x2fd) = uVar1;
  }
  *(double *)(param_1 + 0x328) = *(double *)(param_1 + 800) - *(double *)(param_1 + 0x318);
code_r0x0130fbe9:
  FUN_00413d10(&uStack_28);
  FUN_00413cc0(auStack_20);
  FUN_00413d10(&uStack_10);
  return;
}


//==== 0x130e680 FUN_0130e680

undefined8 * FUN_0130e680(longlong param_1,undefined8 *param_2,undefined8 param_3)

{
  longlong lVar1;
  ulonglong uVar2;
  int iVar3;
  int iVar4;
  undefined8 uStack_a0;
  undefined8 uStack_98;
  undefined8 uStack_90;
  undefined8 uStack_80;
  undefined8 uStack_78;
  undefined8 uStack_70;
  undefined8 uStack_68;
  undefined8 uStack_60;
  undefined8 uStack_58;
  undefined1 auStack_50 [32];
  
  lVar1 = *(longlong *)(param_1 + 0x2c0);
  if (*(longlong *)(lVar1 + 0x10) < 1) {
    FUN_0081d920(&uStack_80,uRam00000000032c75e0,param_3);
    *param_2 = uStack_80;
    param_2[1] = uStack_78;
    param_2[2] = uStack_70;
    param_2[3] = *param_2;
    param_2[4] = param_2[1];
    param_2[5] = param_2[2];
  }
  else {
    if (*(longlong *)(lVar1 + 0x10) == 0) {
      FUN_0057d730(0,0xffffffffffffffff,lVar1);
    }
    FUN_0081d920(&uStack_68,**(longlong **)(lVar1 + 8) + 8,param_3);
    *param_2 = uStack_68;
    param_2[1] = uStack_60;
    param_2[2] = uStack_58;
    param_2[3] = *param_2;
    param_2[4] = param_2[1];
    param_2[5] = param_2[2];
    iVar4 = *(int *)(*(longlong *)(param_1 + 0x2c0) + 0x10) + -1;
    iVar3 = 1;
    if (0 < iVar4) {
      do {
        lVar1 = *(longlong *)(param_1 + 0x2c0);
        uVar2 = (ulonglong)iVar3;
        if (*(ulonglong *)(lVar1 + 0x10) <= uVar2) {
          FUN_0057d730(uVar2,*(ulonglong *)(lVar1 + 0x10) - 1,lVar1);
        }
        FUN_0081d920(auStack_50,*(longlong *)(*(longlong *)(lVar1 + 8) + uVar2 * 8) + 8,param_3);
        FUN_0081c5a0(&uStack_a0,param_2,auStack_50);
        *param_2 = uStack_a0;
        param_2[1] = uStack_98;
        param_2[2] = uStack_90;
        FUN_0081c540(&uStack_a0,param_2 + 3,auStack_50);
        param_2[3] = uStack_a0;
        param_2[4] = uStack_98;
        param_2[5] = uStack_90;
        iVar3 = iVar3 + 1;
        iVar4 = iVar4 + -1;
      } while (iVar4 != 0);
    }
  }
  return param_2;
}


//==== 0x1311330 FUN_01311330

void FUN_01311330(longlong *param_1)

{
  int iVar1;
  
  FUN_01312320(param_1);
  FUN_00409ff0();
  (**(code **)(*param_1 + 0x88))(param_1);
  iVar1 = FUN_0040a050(0x7fffffff);
  *(int *)(param_1 + 0x5f) = iVar1 + 1;
  return;
}


//==== 0x1311fa0 FUN_01311fa0

/* WARNING: Globals starting with '_' overlap smaller symbols at the same address */

void FUN_01311fa0(longlong *param_1,undefined8 param_2)

{
  char cVar1;
  undefined4 uVar2;
  int iVar3;
  undefined8 uVar4;
  undefined1 auStack_f8 [40];
  longlong lStack_d0;
  longlong lStack_c8;
  longlong lStack_c0;
  undefined8 uStack_b8;
  undefined8 uStack_b0;
  undefined8 uStack_a8;
  undefined8 uStack_a0;
  undefined8 uStack_98;
  undefined8 uStack_90;
  ulonglong uStack_88;
  ulonglong uStack_80;
  ulonglong uStack_78;
  ulonglong uStack_70;
  ulonglong uStack_68;
  ulonglong uStack_60;
  undefined1 auStack_58 [24];
  undefined1 auStack_40 [32];
  
  FUN_0057fec0(param_1[0x58] + 8);
  FUN_012a70f0(param_1);
  FUN_0129e1a0(param_1);
  uStack_60 = (ulonglong)UNK_01312290;
  uStack_70 = *puRam00000000032caf38 ^ uStack_60;
  uStack_68 = *puRam00000000032caf38 ^ uStack_60;
  uStack_60 = *puRam00000000032caf38 ^ uStack_60;
  param_1[0x5c] = uStack_70;
  param_1[0x5d] = uStack_68;
  param_1[0x5e] = uStack_60;
  uStack_88 = *puRam00000000032caf38;
  uStack_80 = *puRam00000000032caf38;
  uStack_78 = *puRam00000000032caf38;
  param_1[0x59] = uStack_88;
  param_1[0x5a] = uStack_80;
  param_1[0x5b] = uStack_78;
  *(undefined4 *)(param_1 + 0x66) = 0;
  FUN_01311dd0(auStack_f8,param_2,0);
  uVar2 = FUN_012a7400(param_1);
  *(undefined4 *)(param_1 + 0x66) = uVar2;
  *(undefined4 *)((longlong)param_1 + 0x334) = *(undefined4 *)(param_1[0x58] + 0x10);
  uVar4 = (**(code **)(*param_1 + 0x10))(param_1);
  uVar2 = FUN_012ac7f0(uVar4);
  *(undefined4 *)(param_1 + 0x67) = uVar2;
  FUN_01311dd0(auStack_f8,param_2,1);
  cVar1 = FUN_012a6ec0(param_1,auStack_40,auStack_58,uRam00000000032c4e18);
  if (cVar1 != '\0') {
    FUN_0081c5a0(&lStack_d0,auStack_40,param_1 + 0x59);
    param_1[0x59] = lStack_d0;
    param_1[0x5a] = lStack_c8;
    param_1[0x5b] = lStack_c0;
    FUN_0081c540(&lStack_d0,auStack_58,param_1 + 0x5c);
    param_1[0x5c] = lStack_d0;
    param_1[0x5d] = lStack_c8;
    param_1[0x5e] = lStack_c0;
  }
  if ((double)param_1[0x5c] <= (double)param_1[0x59] &&
      (double)param_1[0x59] != (double)param_1[0x5c]) {
    uStack_a0 = 0x3ff0000000000000;
    uStack_98 = 0x3ff0000000000000;
    uStack_90 = 0x3ff0000000000000;
    param_1[0x59] = 0x3ff0000000000000;
    param_1[0x5a] = 0x3ff0000000000000;
    param_1[0x5b] = 0x3ff0000000000000;
    uStack_b8 = 0xbff0000000000000;
    uStack_b0 = 0xbff0000000000000;
    uStack_a8 = 0xbff0000000000000;
    param_1[0x5c] = -0x4010000000000000;
    param_1[0x5d] = -0x4010000000000000;
    param_1[0x5e] = -0x4010000000000000;
  }
  FUN_00409ff0();
  iVar3 = FUN_0040a050(0x7fffffff);
  *(int *)(param_1 + 0x5f) = iVar3 + 1;
  return;
}


//==== 0x130f200 FUN_0130f200

void FUN_0130f200(longlong param_1)

{
  FUN_0130f090(param_1,*(undefined8 *)(param_1 + 0x30));
  return;
}


