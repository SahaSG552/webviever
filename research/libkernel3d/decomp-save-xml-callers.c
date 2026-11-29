//==== 0x1313380 FUN_01313380

void FUN_01313380(longlong param_1,longlong *param_2)

{
  longlong *plVar1;
  undefined8 uVar2;
  ulonglong uVar3;
  int iVar4;
  undefined1 auStack_a8 [40];
  undefined8 uStack_80;
  undefined8 uStack_78;
  undefined8 uStack_70;
  undefined8 uStack_68;
  undefined1 *puStack_60;
  longlong lStack_58;
  int iStack_4c;
  undefined8 uStack_48;
  longlong *plStack_40;
  longlong *plStack_38;
  undefined8 uStack_30;
  longlong *plStack_28;
  longlong lStack_20;
  
  puStack_60 = auStack_a8;
  uStack_78 = 0;
  uStack_80 = 0;
  uStack_68 = 0;
  uStack_70 = 0;
  uStack_48 = 0;
  FUN_0129dda0(param_1,param_2);
  (**(code **)(*param_2 + 0x230))(param_2,&UNK_01313b2c,*(undefined4 *)(param_1 + 0x2f8),0);
  (**(code **)(*param_2 + 0x218))
            (param_2,&UNK_01313b40,*(undefined8 *)(param_1 + 800),0x3ff921fb54442d18);
  plVar1 = (longlong *)FUN_00807db0(param_2[6]);
  plStack_38 = (longlong *)(**(code **)(*plVar1 + 0xb8))(plVar1,&UNK_01313b58);
  if (plStack_38 == (longlong *)0x0) {
    plStack_38 = param_2;
  }
  FUN_004416f0(&uStack_68,*(undefined4 *)(param_1 + 0x2f8));
  FUN_004152e0(&uStack_70,uStack_68,0xfde9);
  FUN_00414ba0(&uStack_48,&UNK_01313b70,uStack_70);
  plStack_40 = (longlong *)(**(code **)(*plStack_38 + 0xb8))(plStack_38,uStack_48);
  if ((plStack_40 == (longlong *)0x0) && (0 < *(int *)(param_1 + 0x2f8))) {
    plStack_40 = (longlong *)(**(code **)(*plStack_38 + 0xf0))(plStack_38,uStack_48);
    (**(code **)(*plStack_40 + 0x248))(plStack_40,&UNK_01313b80,*(undefined8 *)(param_1 + 0x10),0);
    (**(code **)(*plStack_40 + 0x248))(plStack_40,&UNK_01313b94,*(undefined8 *)(param_1 + 0x2b0),0);
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313b2c,*(undefined4 *)(param_1 + 0x2f8),0);
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313ba8,*(undefined1 *)(param_1 + 0x2b8),0);
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313bc0,*(undefined1 *)(param_1 + 0x2fc),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313bd8,*(undefined8 *)(param_1 + 0x300),0);
    (**(code **)(*plStack_40 + 0x230))
              (plStack_40,&UNK_01313bf0,*(undefined4 *)(param_1 + 0x80),0x1fffffff);
    (**(code **)(*plStack_40 + 0x218))
              (plStack_40,&UNK_01313c04,*(undefined8 *)(param_1 + 0x318),0x3ff921fb54442d18);
    (**(code **)(*plStack_40 + 0x218))
              (plStack_40,&UNK_01313c18,*(undefined8 *)(param_1 + 0x308),0x3ff921fb54442d18);
    (**(code **)(*plStack_40 + 0x218))
              (plStack_40,&UNK_01313c30,*(undefined8 *)(param_1 + 0x310),0x3ff921fb54442d18);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313c48,*(undefined8 *)(param_1 + 0x2c8),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313c5c,*(undefined8 *)(param_1 + 0x2d0),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313c70,*(undefined8 *)(param_1 + 0x2d8),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313c84,*(undefined8 *)(param_1 + 0x2e0),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313c98,*(undefined8 *)(param_1 + 0x2e8),0);
    (**(code **)(*plStack_40 + 0x218))(plStack_40,&UNK_01313cac,*(undefined8 *)(param_1 + 0x2f0),0);
    (**(code **)(*plStack_40 + 0x1e8))(plStack_40,&UNK_01313cc0,*(undefined1 *)(param_1 + 0x349),1);
    FUN_013127e0(param_1,*(double *)(param_1 + 0x318) - *(double *)(param_1 + 800));
    if (0 < *(longlong *)(*(longlong *)(param_1 + 0x2c0) + 0x10)) {
      plStack_28 = (longlong *)(**(code **)(*plStack_40 + 0xf0))(plStack_40,&UNK_01313cd8);
      iVar4 = *(int *)(*(longlong *)(param_1 + 0x2c0) + 0x10);
      iStack_4c = 0;
      if (-1 < iVar4 + -1) {
        do {
          uStack_30 = (**(code **)(*plStack_28 + 0xf0))(plStack_28,&UNK_01313cec);
          lStack_58 = *(longlong *)(param_1 + 0x2c0);
          uVar3 = (ulonglong)iStack_4c;
          if (*(ulonglong *)(lStack_58 + 0x10) <= uVar3) {
            FUN_0057d730(uVar3,*(ulonglong *)(lStack_58 + 0x10) - 1,lStack_58);
          }
          FUN_0130dd00(*(undefined8 *)(*(longlong *)(lStack_58 + 8) + uVar3 * 8),uStack_30);
          iStack_4c = iStack_4c + 1;
          iVar4 = iVar4 + -1;
        } while (iVar4 != 0);
      }
    }
    iVar4 = FUN_012a7400(param_1);
    if (0 < iVar4) {
      lStack_20 = FUN_00869900(&UNK_00864f78,1);
      FUN_012a7770(param_1,lStack_20);
      uVar2 = (**(code **)(*plStack_40 + 0xf0))(plStack_40,&UNK_01313d00);
      FUN_0052f7c0(*(undefined8 *)(lStack_20 + 0x48),&uStack_78);
      FUN_004152e0(&uStack_80,uStack_78,0);
      FUN_008050c0(uVar2,uStack_80);
      FUN_00410610(lStack_20);
    }
    FUN_013127e0(param_1,*(double *)(param_1 + 800) - *(double *)(param_1 + 0x318));
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313d14,*(undefined4 *)(param_1 + 0x330),0);
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313d2c,*(undefined4 *)(param_1 + 0x334),0);
    (**(code **)(*plStack_40 + 0x230))(plStack_40,&UNK_01313d48,*(undefined4 *)(param_1 + 0x338),0);
  }
  FUN_00413d10(&uStack_80);
  FUN_00413cc0(&uStack_78);
  FUN_00413d10(&uStack_70);
  FUN_00413cc0(&uStack_68);
  FUN_00413d10(&uStack_48);
  return;
}


//==== 0x1325910 FUN_01325910

void FUN_01325910(longlong *param_1,longlong *param_2)

{
  int iVar1;
  undefined8 uVar2;
  undefined8 uVar3;
  undefined1 auStack_68 [40];
  undefined8 uStack_40;
  undefined8 uStack_38;
  undefined1 *puStack_30;
  longlong lStack_20;
  
  puStack_30 = auStack_68;
  uStack_38 = 0;
  uStack_40 = 0;
  FUN_0129dda0(param_1,param_2);
  iVar1 = FUN_012a7400(param_1);
  if (0 < iVar1) {
    lStack_20 = FUN_00869900(&UNK_00864f78,1);
    FUN_012a7770(param_1,lStack_20);
    uVar2 = (**(code **)(*param_2 + 0xf0))(param_2,&UNK_01325a74);
    FUN_0052f7c0(*(undefined8 *)(lStack_20 + 0x48),&uStack_38);
    FUN_004152e0(&uStack_40,uStack_38,0);
    FUN_008050c0(uVar2,uStack_40);
    FUN_00410610(lStack_20);
  }
  iVar1 = FUN_0129e300(param_1);
  if (0 < iVar1) {
    uVar2 = (**(code **)(*param_1 + 0x10))(param_1);
    uVar3 = (**(code **)(*param_2 + 0xf0))(param_2,&UNK_01325a88);
    FUN_012ad700(uVar2,uVar3);
  }
  FUN_00413d10(&uStack_40);
  FUN_00413cc0(&uStack_38);
  return;
}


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


