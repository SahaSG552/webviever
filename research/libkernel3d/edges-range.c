//==== FUN_012ab040 @ 0x12ab040

void FUN_012ab040(undefined8 param_1,undefined8 param_2,undefined4 param_3)

{
  undefined8 uVar1;
  int iVar2;
  int iVar3;
  
  iVar2 = FUN_012a9d50();
  iVar3 = 0;
  if (-1 < iVar2 + -1) {
    do {
      uVar1 = FUN_012a9d60(param_1,iVar3);
      FUN_012a9120(uVar1,param_2,param_3);
      iVar3 = iVar3 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  FUN_012a9a00(param_1);
  return;
}


//==== FUN_012ab0b0 @ 0x12ab0b0

longlong FUN_012ab0b0(longlong param_1)

{
  *(undefined8 *)(param_1 + 8) = 0;
  FUN_012ab150(param_1);
  return param_1;
}


//==== FUN_012ab0e0 @ 0x12ab0e0

longlong FUN_012ab0e0(longlong param_1,undefined8 param_2)

{
  *(undefined8 *)(param_1 + 8) = param_2;
  FUN_012ab150(param_1,0);
  return param_1;
}


//==== FUN_012ab100 @ 0x12ab100

undefined8 FUN_012ab100(int *param_1)

{
  undefined8 uVar1;
  
  if ((*param_1 < 1) || (*(longlong *)(param_1 + 2) == 0)) {
    uVar1 = 0;
  }
  else {
    uVar1 = FUN_012a2310(*(undefined8 *)(param_1 + 2),*param_1);
  }
  return uVar1;
}


//==== FUN_012ab130 @ 0x12ab130

undefined8 FUN_012ab130(undefined8 param_1)

{
  FUN_012ab0b0(param_1);
  return param_1;
}


//==== FUN_012ab150 @ 0x12ab150

void FUN_012ab150(undefined4 *param_1,longlong param_2)

{
  longlong lVar1;
  
  if (param_2 == 0) {
    *param_1 = 0;
  }
  else {
    lVar1 = *(longlong *)(*(longlong *)(param_2 + 0x28) + 0x20);
    *(longlong *)(param_1 + 2) = lVar1;
    if (lVar1 == 0) {
      FUN_00413a10(&UNK_012ab1ac,&UNK_012ab1f8,0x2e8b);
    }
    *param_1 = *(undefined4 *)(param_2 + 8);
  }
  return;
}


//==== FUN_012ab240 @ 0x12ab240

undefined8
FUN_012ab240(undefined8 param_1,undefined8 *param_2,undefined8 *param_3,undefined8 param_4)

{
  longlong lVar1;
  longlong *plVar2;
  undefined8 uVar3;
  
  lVar1 = FUN_012ab460(param_1);
  if (lVar1 == 0) {
    *param_2 = 0;
    param_2[1] = 0;
    param_2[2] = 0;
    *param_3 = 0x3ff0000000000000;
    param_3[1] = 0x3ff0000000000000;
    param_3[2] = 0x3ff0000000000000;
    uVar3 = 0;
  }
  else {
    plVar2 = (longlong *)FUN_012ab460(param_1);
    uVar3 = (**(code **)(*plVar2 + 0xb0))(plVar2,param_2,param_3,param_4);
  }
  return uVar3;
}


//==== FUN_012ab2f0 @ 0x12ab2f0

longlong FUN_012ab2f0(longlong param_1,char param_2,undefined8 param_3)

{
  undefined1 *puVar1;
  longlong lStackX_8;
  undefined1 auStack_68 [40];
  undefined8 uStack_40;
  undefined8 uStack_38;
  undefined1 *puStack_30;
  
  puStack_30 = auStack_68;
  lStackX_8 = param_1;
  puVar1 = auStack_68;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410fb0(param_1,param_2);
    puVar1 = puStack_30;
  }
  puStack_30 = puVar1;
  FUN_012994f0(lStackX_8,0,param_3);
  *(ushort *)(lStackX_8 + 0x288) = *(ushort *)(lStackX_8 + 0x288) | 8;
  FUN_012ab0b0(&uStack_40,0);
  *(undefined8 *)(lStackX_8 + 0x298) = uStack_40;
  *(undefined8 *)(lStackX_8 + 0x2a0) = uStack_38;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410ff0(lStackX_8);
  }
  return lStackX_8;
}


//==== FUN_012ab3c0 @ 0x12ab3c0

void FUN_012ab3c0(void)

{
  FUN_00412bc0();
  return;
}


//==== FUN_012ab3d0 @ 0x12ab3d0

void FUN_012ab3d0(undefined8 param_1,longlong param_2)

{
  longlong *plVar1;
  undefined1 auStack_a8 [128];
  
  plVar1 = (longlong *)FUN_012ab460(param_1);
  if (plVar1 != (longlong *)0x0) {
    if (*(char *)(param_2 + 0x220) == '\0') {
      (**(code **)(*plVar1 + 0x20))(plVar1,param_2);
    }
    else {
      (*(code *)*puRam00000000032c6270)();
      FUN_0129c330(param_1,auStack_a8);
      (*(code *)*puRam00000000032cbe70)(auStack_a8);
      FUN_0129c540(plVar1,param_2);
      (*(code *)*puRam00000000032c54f8)();
    }
  }
  return;
}


//==== FUN_012ab460 @ 0x12ab460

void FUN_012ab460(longlong param_1)

{
  FUN_012ab100(param_1 + 0x298);
  return;
}


//==== FUN_012ab480 @ 0x12ab480

void FUN_012ab480(longlong param_1,undefined8 param_2)

{
  undefined4 uVar1;
  
  FUN_0129d0f0(param_1,param_2);
  uVar1 = FUN_00815e50(param_2,&UNK_012ab4c0);
  *(undefined4 *)(param_1 + 0x298) = uVar1;
  return;
}


//==== FUN_012ab4d0 @ 0x12ab4d0

void FUN_012ab4d0(longlong param_1,longlong *param_2)

{
  undefined4 uVar1;
  
  FUN_0129d620(param_1,param_2);
  uVar1 = (**(code **)(*param_2 + 0x170))(param_2,&UNK_012ab518,0);
  *(undefined4 *)(param_1 + 0x298) = uVar1;
  return;
}


//==== FUN_012ab530 @ 0x12ab530

void FUN_012ab530(undefined8 param_1,longlong param_2)

{
  double dVar1;
  longlong *plVar2;
  undefined1 auStack_b8 [152];
  
  plVar2 = (longlong *)FUN_012ab460(param_1);
  if (plVar2 != (longlong *)0x0) {
    FUN_012a13d0(param_2,param_1);
    FUN_012a1390(param_2);
    FUN_0129cea0(plVar2,auStack_b8);
    FUN_012a14e0(param_2,auStack_b8);
    dVar1 = *(double *)(param_2 + 8);
    (**(code **)(*plVar2 + 0xd0))(plVar2,param_2);
    if (*(double *)(param_2 + 8) <= dVar1 && dVar1 != *(double *)(param_2 + 8)) {
      *(undefined8 *)(param_2 + 0x50) = param_1;
    }
    FUN_012a1350(param_2);
    FUN_012a1350(param_2);
  }
  return;
}


//==== FUN_012ab5d0 @ 0x12ab5d0

void FUN_012ab5d0(longlong param_1,undefined8 param_2)

{
  FUN_0129da20(param_1,param_2);
  FUN_00816b00(param_2,&UNK_012ab610,*(undefined4 *)(param_1 + 0x298));
  return;
}


//==== FUN_012ab620 @ 0x12ab620

void FUN_012ab620(longlong param_1,longlong *param_2)

{
  FUN_0129dda0(param_1,param_2);
  (**(code **)(*param_2 + 0x230))(param_2,&UNK_012ab668,*(undefined4 *)(param_1 + 0x298),0);
  return;
}


//==== FUN_012ab680 @ 0x12ab680

void FUN_012ab680(longlong *param_1)

{
  FUN_012ab150(param_1 + 0x53);
  (**(code **)(*param_1 + 0x88))(param_1);
  return;
}


//==== FUN_012ab6b0 @ 0x12ab6b0

void FUN_012ab6b0(longlong param_1)

{
  FUN_0084a0a0(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012ab6d0 @ 0x12ab6d0

void FUN_012ab6d0(longlong param_1,longlong param_2)

{
  *(undefined1 *)(param_1 + 0x18) = *(undefined1 *)(param_2 + 0x18);
  FUN_0084a540(*(undefined8 *)(param_1 + 0x10));
  FUN_00846e40(*(undefined8 *)(param_1 + 0x10),*(undefined8 *)(param_2 + 0x10));
  return;
}


//==== FUN_012ab710 @ 0x12ab710

undefined8 * FUN_012ab710(undefined8 *param_1,longlong *param_2)

{
  undefined8 *puVar1;
  undefined8 uVar2;
  
  puVar1 = (undefined8 *)FUN_012ab7c0(*param_1,1,param_2);
  (**(code **)*puVar1)(puVar1,param_1);
  if (param_2 != (longlong *)0x0) {
    uVar2 = (**(code **)(*param_2 + 0x10))(param_2);
    FUN_012abf40(uVar2,puVar1);
  }
  return puVar1;
}


//==== FUN_012ab760 @ 0x12ab760

longlong * FUN_012ab760(longlong param_1)

{
  longlong *plVar1;
  undefined1 auStack_98 [128];
  
  plVar1 = (longlong *)FUN_012ab710(param_1,0);
  if (*(longlong *)(param_1 + 8) != 0) {
    FUN_012999e0(*(longlong *)(param_1 + 8),auStack_98);
    (**(code **)(*plVar1 + 0x10))(plVar1,auStack_98);
    plVar1[1] = 0;
  }
  return plVar1;
}


//==== FUN_012ab7c0 @ 0x12ab7c0

longlong FUN_012ab7c0(longlong param_1,char param_2,undefined8 param_3)

{
  undefined1 *puVar1;
  undefined8 uVar2;
  longlong lStackX_8;
  undefined1 auStack_48 [40];
  undefined1 *puStack_20;
  
  puStack_20 = auStack_48;
  lStackX_8 = param_1;
  puVar1 = auStack_48;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410fb0(param_1,param_2);
    puVar1 = puStack_20;
  }
  puStack_20 = puVar1;
  *(undefined8 *)(lStackX_8 + 8) = param_3;
  *(undefined1 *)(lStackX_8 + 0x18) = 1;
  uVar2 = FUN_00849f80(&UNK_008412b8,1);
  *(undefined8 *)(lStackX_8 + 0x10) = uVar2;
  *(undefined4 *)(lStackX_8 + 0x1c) = 0x1fffffff;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410ff0(lStackX_8);
  }
  return lStackX_8;
}


//==== FUN_012ab880 @ 0x12ab880

void FUN_012ab880(void)

{
  FUN_00412bc0();
  return;
}


//==== FUN_012ab890 @ 0x12ab890

void FUN_012ab890(longlong param_1,uint param_2)

{
  FUN_00411050(param_1,param_2);
  FUN_00410610(*(undefined8 *)(param_1 + 0x10));
  FUN_004105e0(param_1,param_2 & 0xfffffffc);
  if ('\0' < (char)param_2) {
    FUN_00410fd0(param_1);
  }
  return;
}


//==== FUN_012ab8e0 @ 0x12ab8e0

double * FUN_012ab8e0(longlong param_1,double *param_2)

{
  double *pdVar1;
  double *pdVar2;
  double dVar3;
  double dStack_58;
  double dStack_50;
  double dStack_48;
  double dStack_40;
  double dStack_38;
  double dStack_30;
  
  FUN_012abc20(param_1,&dStack_40,*(int *)(*(longlong *)(param_1 + 0x10) + 0x14) + -1);
  FUN_012abc20(param_1,&dStack_58,0);
  *param_2 = dStack_40 - dStack_58;
  param_2[1] = dStack_38 - dStack_50;
  param_2[2] = dStack_30 - dStack_48;
  dVar3 = (double)FUN_00821f30(param_2);
  pdVar2 = pdRam00000000032c8ba8;
  if (dVar3 < *pdRam00000000032cbfd8 || dVar3 == *pdRam00000000032cbfd8) {
    pdVar1 = pdRam00000000032c8ba8 + 1;
    *param_2 = *pdRam00000000032c8ba8;
    param_2[1] = *pdVar1;
    param_2[2] = pdVar2[2];
  }
  else {
    FUN_008220b0(param_2);
  }
  return param_2;
}


//==== FUN_012ab990 @ 0x12ab990

void FUN_012ab990(longlong param_1)

{
  undefined8 uVar1;
  int iVar2;
  int iVar3;
  
  (*(code *)*puRam00000000032c4e10)(3);
  iVar2 = FUN_012aba50();
  iVar3 = 0;
  if (-1 < iVar2 + -1) {
    do {
      uVar1 = FUN_00849dd0(*(undefined8 *)(param_1 + 0x10),iVar3);
      (*(code *)*puRam00000000032c49e0)(uVar1);
      iVar3 = iVar3 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  (*(code *)*puRam00000000032cc2e8)();
  return;
}


//==== FUN_012aba00 @ 0x12aba00

undefined8 FUN_012aba00(longlong param_1,undefined8 param_2)

{
  longlong lVar1;
  undefined1 auStack_30 [24];
  
  lVar1 = *(longlong *)(param_1 + 8);
  if (lVar1 == 0) {
    FUN_012ab8e0(param_1,param_2);
  }
  else {
    FUN_012ab8e0(param_1,auStack_30);
    FUN_0129e680(lVar1,param_2,auStack_30);
  }
  return param_2;
}


//==== FUN_012aba50 @ 0x12aba50

undefined4 FUN_012aba50(longlong param_1)

{
  return *(undefined4 *)(*(longlong *)(param_1 + 0x10) + 0x14);
}


//==== FUN_012aba60 @ 0x12aba60

undefined8 FUN_012aba60(longlong param_1,undefined8 param_2)

{
  FUN_00849d10(*(undefined8 *)(param_1 + 0x10),param_2,0);
  return param_2;
}


//==== FUN_012aba80 @ 0x12aba80

undefined8 FUN_012aba80(longlong param_1,undefined8 param_2)

{
  longlong lVar1;
  undefined1 auStack_30 [24];
  
  lVar1 = *(longlong *)(param_1 + 8);
  if (lVar1 == 0) {
    FUN_012aba60(param_1,param_2);
  }
  else {
    FUN_012aba60(param_1,auStack_30);
    FUN_0129b120(lVar1,param_2,auStack_30);
  }
  return param_2;
}


//==== FUN_012abad0 @ 0x12abad0

undefined8 FUN_012abad0(longlong param_1,undefined8 param_2)

{
  longlong lVar1;
  undefined1 auStack_30 [24];
  
  lVar1 = *(longlong *)(param_1 + 8);
  if (lVar1 == 0) {
    FUN_012abb70(param_1,param_2);
  }
  else {
    FUN_012abb70(param_1,auStack_30);
    FUN_0129b120(lVar1,param_2,auStack_30);
  }
  return param_2;
}


//==== FUN_012abb20 @ 0x12abb20

undefined8 FUN_012abb20(longlong param_1,undefined8 param_2)

{
  longlong lVar1;
  undefined1 auStack_30 [24];
  
  lVar1 = *(longlong *)(param_1 + 8);
  if (lVar1 == 0) {
    FUN_012abc20(param_1,param_2);
  }
  else {
    FUN_012abc20(param_1,auStack_30);
    FUN_0129b120(lVar1,param_2,auStack_30);
  }
  return param_2;
}


//==== FUN_012abb70 @ 0x12abb70

undefined8 FUN_012abb70(longlong param_1,undefined8 param_2)

{
  FUN_0084a3d0(*(undefined8 *)(param_1 + 0x10),param_2);
  return param_2;
}


//==== FUN_012abb90 @ 0x12abb90

double FUN_012abb90(undefined8 param_1)

{
  int iVar1;
  int iVar2;
  double dVar3;
  double dVar4;
  undefined1 auStack_68 [24];
  undefined1 auStack_50 [48];
  
  dVar4 = 0.0;
  iVar1 = FUN_012aba50(param_1);
  iVar1 = iVar1 + -1;
  iVar2 = 1;
  dVar3 = 0.0;
  if (0 < iVar1) {
    do {
      FUN_012abc20(param_1,auStack_50,iVar2 + -1);
      FUN_012abc20(param_1,auStack_68,iVar2);
      dVar3 = (double)FUN_0081cf50(auStack_50,auStack_68);
      dVar4 = dVar4 + dVar3;
      iVar2 = iVar2 + 1;
      iVar1 = iVar1 + -1;
      dVar3 = dVar4;
    } while (iVar1 != 0);
  }
  return dVar3;
}


//==== FUN_012abc20 @ 0x12abc20

undefined8 FUN_012abc20(longlong param_1,undefined8 param_2)

{
  FUN_00849d10(*(undefined8 *)(param_1 + 0x10),param_2);
  return param_2;
}


//==== FUN_012abc40 @ 0x12abc40

void FUN_012abc40(longlong param_1)

{
  FUN_00847050(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012abc60 @ 0x12abc60

void FUN_012abc60(longlong param_1)

{
  FUN_00849cc0(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012abc80 @ 0x12abc80

void FUN_012abc80(longlong param_1,undefined1 param_2)

{
  *(undefined1 *)(param_1 + 0x19) = param_2;
  return;
}


//==== FUN_012abc90 @ 0x12abc90

void FUN_012abc90(undefined8 param_1,double param_2)

{
  int iVar1;
  int iVar2;
  int iVar3;
  double dVar4;
  undefined1 auStack_138 [24];
  undefined1 auStack_120 [32];
  double dStack_100;
  double dStack_f8;
  double dStack_f0;
  double dStack_e8;
  double dStack_e0;
  double dStack_d8;
  double dStack_d0;
  double dStack_c8;
  double dStack_c0;
  double dStack_b8;
  double dStack_b0;
  double dStack_a8;
  double dStack_a0;
  double dStack_98;
  double dStack_90;
  double dStack_88;
  double dStack_80;
  double dStack_78;
  double dStack_70;
  double dStack_68;
  double dStack_60;
  
  dVar4 = 0.0;
  iVar1 = FUN_012aba50();
  iVar2 = 0;
  if (-1 < iVar1 + -2) {
    iVar1 = iVar1 + -1;
    do {
      FUN_012abc20(param_1,auStack_120,iVar2);
      iVar3 = iVar2 + 1;
      FUN_012abc20(param_1,auStack_138,iVar3);
      dStack_c0 = (double)FUN_0081cf50(auStack_120,auStack_138);
      dVar4 = dVar4 + dStack_c0;
      if (param_2 + *pdRam00000000032cbfd8 < dVar4) {
        FUN_012abc60(param_1,iVar2 + 2);
        FUN_012abc20(param_1,&dStack_e8,iVar2);
        FUN_012abc20(param_1,&dStack_70,iVar3);
        FUN_012abc20(param_1,&dStack_88,iVar2);
        dStack_a0 = dStack_70 - dStack_88;
        dStack_98 = dStack_68 - dStack_80;
        dStack_90 = dStack_60 - dStack_78;
        dStack_b8 = dStack_a0 * (param_2 - (dVar4 - dStack_c0));
        dStack_b0 = dStack_98 * (param_2 - (dVar4 - dStack_c0));
        dStack_a8 = dStack_90 * (param_2 - (dVar4 - dStack_c0));
        dStack_d0 = dStack_b8 / dStack_c0;
        dStack_c8 = dStack_b0 / dStack_c0;
        dStack_c0 = dStack_a8 / dStack_c0;
        dStack_100 = dStack_e8 + dStack_d0;
        dStack_f8 = dStack_e0 + dStack_c8;
        dStack_f0 = dStack_d8 + dStack_c0;
        FUN_012abf00(param_1,iVar3,&dStack_100);
        return;
      }
      iVar2 = iVar2 + 1;
      iVar1 = iVar1 + -1;
    } while (iVar1 != 0);
  }
  return;
}


//==== FUN_012abf00 @ 0x12abf00

void FUN_012abf00(longlong param_1)

{
  FUN_00849e80(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012abf20 @ 0x12abf20

void FUN_012abf20(longlong param_1)

{
  FUN_008471b0(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012abf40 @ 0x12abf40

void FUN_012abf40(longlong param_1,longlong param_2)

{
  *(undefined8 *)(param_2 + 8) = *(undefined8 *)(param_1 + 8);
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012abf60 @ 0x12abf60

undefined8 FUN_012abf60(longlong param_1)

{
  undefined8 uVar1;
  
  uVar1 = FUN_012b7010(&UNK_0126da20,1,*(undefined8 *)(param_1 + 8));
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10),uVar1);
  return uVar1;
}


//==== FUN_012abfa0 @ 0x12abfa0

undefined8 FUN_012abfa0(longlong param_1)

{
  undefined8 uVar1;
  
  uVar1 = FUN_012b6df0(&UNK_0126d5e8,1,*(undefined8 *)(param_1 + 8));
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10),uVar1);
  return uVar1;
}


//==== FUN_012abfe0 @ 0x12abfe0

longlong FUN_012abfe0(longlong param_1,undefined8 *param_2,undefined8 param_3,undefined8 param_4,
                     double param_5,double param_6)

{
  undefined4 uVar1;
  longlong lVar2;
  double dVar3;
  undefined8 uStack_40;
  undefined8 uStack_38;
  undefined8 uStack_30;
  
  lVar2 = 0;
  dVar3 = (double)FUN_00821f30(param_3);
  if (*pdRam00000000032cbfd8 <= dVar3 && dVar3 != *pdRam00000000032cbfd8) {
    dVar3 = (double)FUN_00821f30(param_4);
    if (*pdRam00000000032cbfd8 <= dVar3 && dVar3 != *pdRam00000000032cbfd8) {
      lVar2 = FUN_012ab7c0(&UNK_0126dc28,1,*(undefined8 *)(param_1 + 8));
      *(undefined1 *)(lVar2 + 0x18) = 5;
      FUN_00849c80(*(undefined8 *)(lVar2 + 0x10),1);
      FUN_0084a0a0(*(undefined8 *)(lVar2 + 0x10),param_2);
      *(undefined8 *)(lVar2 + 0x40) = *param_2;
      *(undefined8 *)(lVar2 + 0x48) = param_2[1];
      *(undefined8 *)(lVar2 + 0x50) = param_2[2];
      FUN_0081c480(&uStack_40,param_3);
      *(undefined8 *)(lVar2 + 0x20) = uStack_40;
      *(undefined8 *)(lVar2 + 0x28) = uStack_38;
      *(undefined8 *)(lVar2 + 0x30) = uStack_30;
      *(double *)(lVar2 + 0x78) = param_5;
      dVar3 = (double)FUN_00821f30(param_3);
      uVar1 = FUN_0040cb70(dVar3 / param_5);
      *(undefined4 *)(lVar2 + 0x3c) = uVar1;
      FUN_0081c480(&uStack_40,param_4);
      *(undefined8 *)(lVar2 + 0x58) = uStack_40;
      *(undefined8 *)(lVar2 + 0x60) = uStack_38;
      *(undefined8 *)(lVar2 + 0x68) = uStack_30;
      *(double *)(lVar2 + 0x70) = param_6;
      dVar3 = (double)FUN_00821f30(param_4);
      uVar1 = FUN_0040cb70(dVar3 / param_6);
      *(undefined4 *)(lVar2 + 0x38) = uVar1;
      FUN_00522f60(*(undefined8 *)(param_1 + 0x10),lVar2);
    }
  }
  return lVar2;
}


//==== FUN_012ac130 @ 0x12ac130

longlong FUN_012ac130(longlong param_1,undefined8 param_2,undefined8 param_3)

{
  longlong lVar1;
  
  lVar1 = FUN_012ab7c0(&UNK_0126cc40,1,*(undefined8 *)(param_1 + 8));
  FUN_00849c80(*(undefined8 *)(lVar1 + 0x10),2);
  FUN_0084a0a0(*(undefined8 *)(lVar1 + 0x10),param_2);
  FUN_0084a0a0(*(undefined8 *)(lVar1 + 0x10),param_3);
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10),lVar1);
  return lVar1;
}


//==== FUN_012ac1a0 @ 0x12ac1a0

void FUN_012ac1a0(undefined8 param_1,undefined8 param_2,undefined8 param_3,undefined8 param_4)

{
  undefined8 uStack_20;
  undefined8 uStack_18;
  undefined8 uStack_10;
  
  uStack_20 = param_2;
  uStack_18 = param_3;
  uStack_10 = param_4;
  FUN_012ac1d0(param_1,&uStack_20);
  return;
}


//==== FUN_012ac1d0 @ 0x12ac1d0

longlong FUN_012ac1d0(longlong param_1,undefined8 param_2)

{
  longlong lVar1;
  
  lVar1 = FUN_012ab7c0(&UNK_0126cc40,1,*(undefined8 *)(param_1 + 8));
  *(undefined1 *)(lVar1 + 0x18) = 0;
  FUN_00849cc0(*(undefined8 *)(lVar1 + 0x10),1);
  FUN_00849e80(*(undefined8 *)(lVar1 + 0x10),0,param_2);
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10),lVar1);
  return lVar1;
}


//==== FUN_012ac230 @ 0x12ac230

longlong FUN_012ac230(longlong param_1)

{
  longlong lVar1;
  
  lVar1 = FUN_012ab7c0(&UNK_0126cc40,1,*(undefined8 *)(param_1 + 8));
  *(undefined1 *)(lVar1 + 0x18) = 4;
  FUN_00522f60(*(undefined8 *)(param_1 + 0x10),lVar1);
  return lVar1;
}


//==== FUN_012ac270 @ 0x12ac270

void FUN_012ac270(longlong param_1)

{
  (**(code **)(**(longlong **)(param_1 + 0x10) + 0x10))(*(longlong **)(param_1 + 0x10));
  return;
}


//==== FUN_012ac290 @ 0x12ac290

void FUN_012ac290(longlong param_1)

{
  longlong lVar1;
  int iVar2;
  int iVar3;
  
  iVar3 = FUN_012ac7f0(param_1);
  do {
    iVar2 = iVar3;
    iVar3 = iVar2 + -1;
    if (iVar3 < 0) break;
    lVar1 = FUN_012ac800(param_1,iVar3);
  } while (*(char *)(lVar1 + 0x19) != '\0');
  FUN_005236e0(*(undefined8 *)(param_1 + 0x10),(longlong)iVar2);
  return;
}


//==== FUN_012ac2e0 @ 0x12ac2e0

void FUN_012ac2e0(undefined8 param_1,undefined8 param_2)

{
  char cVar1;
  int iVar2;
  int iVar3;
  longlong lVar4;
  int iVar5;
  int iVar6;
  undefined8 uStack_110;
  undefined8 uStack_108;
  undefined8 uStack_f8;
  undefined8 uStack_f0;
  undefined8 uStack_e0;
  undefined8 uStack_d8;
  undefined8 uStack_d0;
  undefined8 uStack_c8;
  undefined8 uStack_c0;
  undefined8 uStack_b8;
  undefined8 uStack_a8;
  undefined8 uStack_a0;
  undefined8 uStack_98;
  undefined8 uStack_90;
  undefined8 uStack_80;
  undefined8 uStack_78;
  undefined8 uStack_70;
  undefined8 uStack_68;
  undefined8 uStack_58;
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined8 uStack_40;
  
  iVar2 = FUN_012ac7f0();
  iVar5 = 0;
  if (-1 < iVar2 + -1) {
    do {
      lVar4 = FUN_012ac800(param_1,iVar5);
      if ((*(char *)(lVar4 + 0x18) == '\x02') &&
         (cVar1 = FUN_0081c630(lVar4 + 0x40,uRam00000000032c8ba8), cVar1 != '\0')) {
        FUN_012aba60(lVar4,&uStack_70);
        uStack_80 = uStack_70;
        uStack_78 = uStack_68;
        FUN_012abb70(lVar4,&uStack_98);
        uStack_a8 = uStack_98;
        uStack_a0 = uStack_90;
        FUN_012b70c0(lVar4,&uStack_c0);
        uStack_d0 = uStack_c0;
        uStack_c8 = uStack_b8;
        FUN_00859b40(param_2,&uStack_80,&uStack_a8,&uStack_d0);
      }
      else if ((*(char *)(lVar4 + 0x18) == '\x03') &&
              (cVar1 = FUN_0081c630(lVar4 + 0x40,uRam00000000032c8ba8), cVar1 != '\0')) {
        uStack_e0 = *(undefined8 *)(lVar4 + 0x20);
        uStack_d8 = *(undefined8 *)(lVar4 + 0x28);
        FUN_00859c40(param_2,&uStack_e0,*(undefined8 *)(lVar4 + 0x38));
      }
      else {
        iVar3 = FUN_012aba50();
        iVar6 = 0;
        if (-1 < iVar3 + -2) {
          iVar3 = iVar3 + -1;
          do {
            FUN_012abc20(lVar4,&uStack_f8,iVar6);
            uStack_48 = uStack_f8;
            uStack_40 = uStack_f0;
            FUN_012abc20(lVar4,&uStack_110,iVar6 + 1);
            uStack_58 = uStack_110;
            uStack_50 = uStack_108;
            cVar1 = FUN_00857930(&uStack_48,&uStack_58);
            if (cVar1 == '\0') {
              FUN_0085da70(param_2,&uStack_48,&uStack_58);
            }
            iVar6 = iVar6 + 1;
            iVar3 = iVar3 + -1;
          } while (iVar3 != 0);
        }
      }
      iVar5 = iVar5 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


//==== FUN_012ac510 @ 0x12ac510

longlong FUN_012ac510(longlong param_1,char param_2,undefined8 param_3)

{
  undefined1 *puVar1;
  undefined8 uVar2;
  longlong lStackX_8;
  undefined1 auStack_48 [40];
  undefined1 *puStack_20;
  
  puStack_20 = auStack_48;
  lStackX_8 = param_1;
  puVar1 = auStack_48;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410fb0(param_1,param_2);
    puVar1 = puStack_20;
  }
  puStack_20 = puVar1;
  *(undefined8 *)(lStackX_8 + 8) = param_3;
  uVar2 = FUN_005d7d80(&UNK_005d64f0,1);
  *(undefined8 *)(lStackX_8 + 0x10) = uVar2;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410ff0(lStackX_8);
  }
  return lStackX_8;
}


//==== FUN_012ac5c0 @ 0x12ac5c0

void FUN_012ac5c0(void)

{
  FUN_00412bc0();
  return;
}


//==== FUN_012ac5d0 @ 0x12ac5d0

void FUN_012ac5d0(longlong param_1,int param_2)

{
  FUN_00522ff0(*(undefined8 *)(param_1 + 0x10),(longlong)param_2);
  return;
}


//==== FUN_012ac5f0 @ 0x12ac5f0

void FUN_012ac5f0(longlong param_1,uint param_2)

{
  FUN_00411050(param_1,param_2);
  FUN_00410610(*(undefined8 *)(param_1 + 0x10));
  FUN_004105e0(param_1,param_2 & 0xfffffffc);
  if ('\0' < (char)param_2) {
    FUN_00410fd0(param_1);
  }
  return;
}


//==== FUN_012ac640 @ 0x12ac640

void FUN_012ac640(undefined8 param_1)

{
  int iVar1;
  longlong *plVar2;
  
  iVar1 = FUN_012ac7f0(param_1);
  iVar1 = iVar1 + -1;
  if (-1 < iVar1) {
    do {
      plVar2 = (longlong *)FUN_012ac800(param_1,iVar1);
      if (*(char *)((longlong)plVar2 + 0x19) == '\0') {
        return;
      }
      (**(code **)(*plVar2 + 0x18))(plVar2);
      iVar1 = iVar1 + -1;
    } while (iVar1 != -1);
  }
  return;
}


//==== FUN_012ac690 @ 0x12ac690

void FUN_012ac690(undefined8 param_1,longlong param_2)

{
  longlong lVar1;
  bool bVar2;
  char cVar3;
  int iVar4;
  longlong *plVar5;
  int iVar6;
  
  bVar2 = false;
  iVar4 = FUN_012ac7f0();
  iVar6 = 0;
  if (-1 < iVar4 + -1) {
    do {
      lVar1 = FUN_012ac800(param_1,iVar6);
      if (((*(int *)(lVar1 + 0x1c) == 0x1fffffff) || (cVar3 = FUN_012b0c10(param_2), cVar3 != '\0'))
         || (*(char *)(param_2 + 0x210) != '\0')) {
        if (bVar2) {
          (*(code *)*puRam00000000032c4458)();
          bVar2 = false;
        }
      }
      else {
        if (!bVar2) {
          (*(code *)*puRam00000000032c5248)(1);
          bVar2 = true;
        }
        FUN_00861bf0(*(undefined4 *)(lVar1 + 0x1c),0x3ff0000000000000);
      }
      plVar5 = (longlong *)FUN_012ac800(param_1,iVar6);
      (**(code **)(*plVar5 + 0x18))(plVar5);
      iVar6 = iVar6 + 1;
      iVar4 = iVar4 + -1;
    } while (iVar4 != 0);
  }
  if (bVar2) {
    (*(code *)*puRam00000000032c4458)();
  }
  return;
}


//==== FUN_012ac780 @ 0x12ac780

void FUN_012ac780(undefined8 param_1)

{
  int iVar1;
  longlong *plVar2;
  int iVar3;
  
  iVar1 = FUN_012ac7f0();
  iVar3 = 0;
  if (-1 < iVar1 + -1) {
    do {
      plVar2 = (longlong *)FUN_012ac800(param_1,iVar3);
      if (*(char *)((longlong)plVar2 + 0x19) != '\0') {
        return;
      }
      (**(code **)(*plVar2 + 0x18))(plVar2);
      iVar3 = iVar3 + 1;
      iVar1 = iVar1 + -1;
    } while (iVar1 != 0);
  }
  return;
}


//==== FUN_012ac7e0 @ 0x12ac7e0

undefined4 FUN_012ac7e0(longlong param_1)

{
  return *(undefined4 *)(*(longlong *)(param_1 + 0x10) + 0x18);
}


//==== FUN_012ac7f0 @ 0x12ac7f0

undefined4 FUN_012ac7f0(longlong param_1)

{
  return *(undefined4 *)(*(longlong *)(param_1 + 0x10) + 0x10);
}


//==== FUN_012ac800 @ 0x12ac800

void FUN_012ac800(longlong param_1,int param_2)

{
  FUN_00523230(*(undefined8 *)(param_1 + 0x10),(longlong)param_2);
  return;
}


//==== FUN_012ac820 @ 0x12ac820

void FUN_012ac820(undefined8 param_1)

{
  FUN_012b72a0(&UNK_0126e130,1,param_1);
  return;
}


//==== FUN_012ac840 @ 0x12ac840

int FUN_012ac840(undefined8 param_1)

{
  int iVar1;
  int iVar2;
  longlong lVar3;
  
  iVar2 = FUN_012ac7f0(param_1);
  do {
    iVar1 = iVar2;
    iVar2 = iVar1 + -1;
    if (iVar2 < 0) {
      return iVar1;
    }
    lVar3 = FUN_012ac800(param_1,iVar2);
  } while (*(char *)(lVar3 + 0x19) != '\0');
  return iVar1;
}


//==== FUN_012ac880 @ 0x12ac880

void FUN_012ac880(longlong param_1)

{
  FUN_00523330(*(undefined8 *)(param_1 + 0x10));
  return;
}


//==== FUN_012ac8a0 @ 0x12ac8a0

void FUN_012ac8a0(longlong param_1,int param_2,longlong param_3)

{
  *(undefined8 *)(param_3 + 8) = *(undefined8 *)(param_1 + 8);
  FUN_005233c0(*(undefined8 *)(param_1 + 0x10),(longlong)param_2);
  return;
}


//==== FUN_012ac8c0 @ 0x12ac8c0

void FUN_012ac8c0(longlong param_1)

{
  undefined1 *puVar1;
  longlong *plVar2;
  int iVar3;
  longlong lVar4;
  longlong lVar5;
  undefined1 auStack_88 [40];
  undefined1 *puStack_60;
  undefined8 uStack_58;
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined8 uStack_40;
  undefined8 uStack_38;
  int iStack_28;
  int iStack_24;
  undefined8 uStack_20;
  
  puStack_60 = auStack_88;
  iVar3 = *(int *)(*(longlong *)(param_1 + 0x10) + 0x10);
  iStack_28 = iVar3 + -1;
  iStack_24 = 0;
  puVar1 = auStack_88;
  if (-1 < iStack_28) {
    do {
      puStack_60 = puVar1;
      plVar2 = (longlong *)FUN_012ac800(param_1,iStack_24);
      (**(code **)(*plVar2 + 8))(plVar2);
      iStack_24 = iStack_24 + 1;
      iVar3 = iVar3 + -1;
      puVar1 = puStack_60;
    } while (iVar3 != 0);
  }
  iStack_24 = 0;
  *(undefined1 *)(*(longlong *)(param_1 + 0x10) + 0x20) = 0;
  if (0 < iStack_28) {
    do {
      uStack_38 = *(undefined8 *)(param_1 + 0x10);
      lVar4 = (longlong)iStack_24;
      uStack_20 = FUN_00523230(uStack_38,lVar4);
      uStack_48 = *(undefined8 *)(param_1 + 0x10);
      lVar5 = (longlong)iStack_28;
      uStack_40 = uStack_48;
      uStack_50 = FUN_00523230(uStack_48,lVar5);
      FUN_00523510(uStack_48,lVar4,uStack_50);
      uStack_58 = *(undefined8 *)(param_1 + 0x10);
      FUN_00523510(uStack_58,lVar5,uStack_20);
      iStack_24 = iStack_24 + 1;
      iStack_28 = iStack_28 + -1;
    } while (iStack_24 < iStack_28);
  }
  *(undefined1 *)(*(longlong *)(param_1 + 0x10) + 0x20) = 1;
  return;
}


//==== FUN_012ac9f0 @ 0x12ac9f0

void FUN_012ac9f0(undefined8 param_1,longlong param_2)

{
  *(undefined1 *)(*(longlong *)(*(longlong *)(param_2 + 0x90) + 0x10) + 0x20) = 1;
  return;
}


//==== FUN_012aca10 @ 0x12aca10

void FUN_012aca10(undefined8 param_1)

{
  int iVar1;
  
  iVar1 = FUN_012ac7f0(param_1);
  FUN_012ac800(param_1,iVar1 + -1);
  return;
}


//==== FUN_012aca40 @ 0x12aca40

undefined8 * FUN_012aca40(longlong param_1,undefined8 *param_2,int param_3)

{
  undefined8 *puVar1;
  undefined8 *puVar2;
  int iVar3;
  undefined8 uVar4;
  
  iVar3 = FUN_00814cd0(*(undefined8 *)(param_1 + 0x88));
  puVar2 = puRam00000000032c75e0;
  if (param_3 < iVar3) {
    uVar4 = FUN_00814d20(*(undefined8 *)(param_1 + 0x88),param_3);
    FUN_00822e30(uVar4,param_2);
  }
  else {
    puVar1 = puRam00000000032c75e0 + 1;
    *param_2 = *puRam00000000032c75e0;
    param_2[1] = *puVar1;
    param_2[2] = puVar2[2];
  }
  return param_2;
}


//==== FUN_012acaa0 @ 0x12acaa0

void FUN_012acaa0(undefined8 param_1,longlong param_2)

{
  int iVar1;
  int iVar2;
  longlong lVar3;
  int iVar4;
  undefined1 auStack_b8 [40];
  undefined8 uStack_90;
  longlong lStack_88;
  int iStack_7c;
  undefined8 uStack_78;
  longlong lStack_70;
  undefined1 auStack_68 [24];
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined8 uStack_40;
  undefined8 uStack_30;
  
  if (param_2 != 0) {
    uStack_90 = param_1;
    lStack_88 = param_2;
    iVar1 = FUN_00814cd0();
    iStack_7c = 0;
    if (-1 < iVar1 + -1) {
      do {
        uStack_78 = FUN_00814d20(lStack_88,iStack_7c);
        uStack_30 = FUN_00814ae0(uStack_78,&UNK_012acd08);
        iVar2 = FUN_00815e50(uStack_78,&UNK_012acd1c);
        if (iVar2 == 0) {
          FUN_012aca40(auStack_b8,&uStack_50,0);
          FUN_012ac1d0(uStack_90,&uStack_50);
        }
        else if (iVar2 == 1) {
          FUN_012aca40(auStack_b8,&uStack_50,0);
          FUN_012aca40(auStack_b8,auStack_68,1);
          FUN_012ac130(uStack_90,&uStack_50);
        }
        else if (iVar2 == 2) {
          lVar3 = FUN_012abf60(uStack_90);
          lStack_70 = lVar3;
          FUN_00823080(uStack_78,&uStack_50,&UNK_012acd30);
          *(undefined8 *)(lVar3 + 0x20) = uStack_50;
          *(undefined8 *)(lVar3 + 0x28) = uStack_48;
          *(undefined8 *)(lVar3 + 0x30) = uStack_40;
          FUN_00823080(uStack_78,&uStack_50);
          *(undefined8 *)(lVar3 + 0x40) = uStack_50;
          *(undefined8 *)(lVar3 + 0x48) = uStack_48;
          *(undefined8 *)(lVar3 + 0x50) = uStack_40;
          iVar2 = FUN_00814cd0();
          iVar4 = 0;
          if (-1 < iVar2 + -1) {
            do {
              FUN_012aca40(auStack_b8,&uStack_50,iVar4);
              FUN_012ab6b0(lStack_70,&uStack_50);
              iVar4 = iVar4 + 1;
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        else if (iVar2 == 3) {
          lVar3 = FUN_012abfa0(uStack_90);
          lStack_70 = lVar3;
          FUN_00823080(uStack_78,&uStack_50,&UNK_012acd30);
          *(undefined8 *)(lVar3 + 0x20) = uStack_50;
          *(undefined8 *)(lVar3 + 0x28) = uStack_48;
          *(undefined8 *)(lVar3 + 0x30) = uStack_40;
          FUN_00823080(uStack_78,&uStack_50);
          *(undefined8 *)(lVar3 + 0x40) = uStack_50;
          *(undefined8 *)(lVar3 + 0x48) = uStack_48;
          *(undefined8 *)(lVar3 + 0x50) = uStack_40;
          iVar2 = FUN_00814cd0();
          iVar4 = 0;
          if (-1 < iVar2 + -1) {
            do {
              FUN_012aca40(auStack_b8,&uStack_50,iVar4);
              FUN_012ab6b0(lStack_70,&uStack_50);
              iVar4 = iVar4 + 1;
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        iStack_7c = iStack_7c + 1;
        iVar1 = iVar1 + -1;
      } while (iVar1 != 0);
    }
  }
  return;
}


//==== FUN_012acd50 @ 0x12acd50

void FUN_012acd50(undefined8 param_1,undefined8 param_2)

{
  int iVar1;
  int iVar2;
  longlong lVar3;
  undefined8 uVar4;
  undefined1 auStack_68 [24];
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined8 uStack_40;
  
  FUN_012ac270(param_1);
  iVar1 = FUN_008234a0();
  if (-1 < iVar1 + -1) {
    do {
      iVar2 = FUN_008234a0(param_2);
      if (iVar2 < 3) {
        if (iVar2 == 2) {
          lVar3 = FUN_012abf60(param_1);
          FUN_00823530(param_2,&uStack_50);
          *(undefined8 *)(lVar3 + 0x20) = uStack_50;
          *(undefined8 *)(lVar3 + 0x28) = uStack_48;
          *(undefined8 *)(lVar3 + 0x30) = uStack_40;
          FUN_00823530(param_2,&uStack_50);
          *(undefined8 *)(lVar3 + 0x40) = uStack_50;
          *(undefined8 *)(lVar3 + 0x48) = uStack_48;
          *(undefined8 *)(lVar3 + 0x50) = uStack_40;
          iVar2 = FUN_008234a0();
          if (2000 < iVar2) {
            return;
          }
          if (iVar2 < 0) {
            return;
          }
          if (-1 < iVar2 + -1) {
            do {
              FUN_00823530(param_2,&uStack_50);
              FUN_012ab6b0(lVar3,&uStack_50);
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        else if (iVar2 == 0) {
          iVar2 = FUN_008234a0(param_2);
          FUN_00823530(param_2,&uStack_50);
          FUN_012ac1d0(param_1,&uStack_50);
          iVar2 = iVar2 + -1;
          if (0 < iVar2) {
            do {
              FUN_00823530(param_2,&uStack_50);
              FUN_012ac1d0(param_1,&uStack_50);
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        else {
          if (iVar2 != 1) {
            return;
          }
          iVar2 = FUN_008234a0(param_2);
          FUN_00823530(param_2,&uStack_50);
          FUN_00823530(param_2,auStack_68);
          FUN_012ac130(param_1,&uStack_50,auStack_68);
          if (1 < iVar2 + -1) {
            iVar2 = iVar2 + -2;
            do {
              FUN_00823530(param_2,&uStack_50);
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
      }
      else if (iVar2 == 3) {
        lVar3 = FUN_012abfa0(param_1);
        FUN_00823530(param_2,&uStack_50);
        *(undefined8 *)(lVar3 + 0x20) = uStack_50;
        *(undefined8 *)(lVar3 + 0x28) = uStack_48;
        *(undefined8 *)(lVar3 + 0x30) = uStack_40;
        FUN_00823530(param_2,&uStack_50);
        *(undefined8 *)(lVar3 + 0x40) = uStack_50;
        *(undefined8 *)(lVar3 + 0x48) = uStack_48;
        *(undefined8 *)(lVar3 + 0x50) = uStack_40;
        iVar2 = FUN_008234a0();
        if (2000 < iVar2) {
          return;
        }
        if (iVar2 < 0) {
          return;
        }
        if (-1 < iVar2 + -1) {
          do {
            FUN_00823530(param_2,&uStack_50);
            FUN_012ab6b0(lVar3,&uStack_50);
            iVar2 = iVar2 + -1;
          } while (iVar2 != 0);
        }
      }
      else {
        if (iVar2 != 4) {
          return;
        }
        uVar4 = FUN_012ac230(param_1);
        iVar2 = FUN_008234a0();
        if (2000 < iVar2) {
          return;
        }
        if (iVar2 < 0) {
          return;
        }
        if (-1 < iVar2 + -1) {
          do {
            FUN_00823530(param_2,&uStack_50);
            FUN_012ab6b0(uVar4,&uStack_50);
            iVar2 = iVar2 + -1;
          } while (iVar2 != 0);
        }
      }
      iVar1 = iVar1 + -1;
    } while (iVar1 != 0);
  }
  return;
}


//==== FUN_012ad040 @ 0x12ad040

undefined8 * FUN_012ad040(longlong param_1,undefined8 *param_2,int param_3)

{
  undefined8 *puVar1;
  undefined8 *puVar2;
  int iVar3;
  undefined8 uVar4;
  
  iVar3 = (**(code **)(**(longlong **)(param_1 + 0x88) + 0x20))(*(longlong **)(param_1 + 0x88));
  puVar2 = puRam00000000032c75e0;
  if (param_3 < iVar3) {
    uVar4 = (**(code **)(**(longlong **)(param_1 + 0x88) + 0x18))
                      (*(longlong **)(param_1 + 0x88),param_3);
    FUN_00822950(uVar4,param_2);
  }
  else {
    puVar1 = puRam00000000032c75e0 + 1;
    *param_2 = *puRam00000000032c75e0;
    param_2[1] = *puVar1;
    param_2[2] = puVar2[2];
  }
  return param_2;
}


//==== FUN_012ad0b0 @ 0x12ad0b0

void FUN_012ad0b0(undefined8 param_1,longlong *param_2)

{
  int iVar1;
  int iVar2;
  longlong lVar3;
  undefined1 auStack_b8 [40];
  undefined8 uStack_90;
  longlong *plStack_88;
  int iStack_7c;
  longlong *plStack_78;
  longlong lStack_70;
  undefined1 auStack_68 [24];
  undefined8 uStack_50;
  undefined8 uStack_48;
  undefined8 uStack_40;
  longlong *plStack_30;
  
  if (param_2 != (longlong *)0x0) {
    uStack_90 = param_1;
    plStack_88 = param_2;
    iVar1 = (**(code **)(*param_2 + 0x20))();
    iStack_7c = 0;
    if (-1 < iVar1 + -1) {
      do {
        plStack_78 = (longlong *)(**(code **)(*plStack_88 + 0x18))(plStack_88,iStack_7c);
        plStack_30 = (longlong *)(**(code **)(*plStack_78 + 0xd0))(plStack_78,&UNK_012ad344);
        iVar2 = (**(code **)(*plStack_78 + 0x170))(plStack_78,&UNK_012ad358,0);
        if (iVar2 == 0) {
          FUN_012ad040(auStack_b8,&uStack_50);
          FUN_012ac1d0(uStack_90,&uStack_50);
        }
        else if (iVar2 == 1) {
          FUN_012ad040(auStack_b8,&uStack_50,0);
          FUN_012ad040(auStack_b8,auStack_68,1);
          FUN_012ac130(uStack_90,&uStack_50);
        }
        else if (iVar2 == 2) {
          lVar3 = FUN_012abf60(uStack_90);
          lStack_70 = lVar3;
          FUN_00822b00(plStack_78,&uStack_50,&UNK_012ad36c);
          *(undefined8 *)(lVar3 + 0x20) = uStack_50;
          *(undefined8 *)(lVar3 + 0x28) = uStack_48;
          *(undefined8 *)(lVar3 + 0x30) = uStack_40;
          FUN_00822b00(plStack_78,&uStack_50);
          *(undefined8 *)(lVar3 + 0x40) = uStack_50;
          *(undefined8 *)(lVar3 + 0x48) = uStack_48;
          *(undefined8 *)(lVar3 + 0x50) = uStack_40;
          iVar2 = (**(code **)(*plStack_30 + 0x20))();
          if (-1 < iVar2 + -1) {
            do {
              FUN_012ad040(auStack_b8,&uStack_50);
              FUN_012ab6b0(lStack_70,&uStack_50);
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        else if (iVar2 == 3) {
          lVar3 = FUN_012abfa0(uStack_90);
          lStack_70 = lVar3;
          FUN_00822b00(plStack_78,&uStack_50,&UNK_012ad36c);
          *(undefined8 *)(lVar3 + 0x20) = uStack_50;
          *(undefined8 *)(lVar3 + 0x28) = uStack_48;
          *(undefined8 *)(lVar3 + 0x30) = uStack_40;
          FUN_00822b00(plStack_78,&uStack_50);
          *(undefined8 *)(lVar3 + 0x40) = uStack_50;
          *(undefined8 *)(lVar3 + 0x48) = uStack_48;
          *(undefined8 *)(lVar3 + 0x50) = uStack_40;
          iVar2 = (**(code **)(*plStack_30 + 0x20))();
          if (-1 < iVar2 + -1) {
            do {
              FUN_012ad040(auStack_b8,&uStack_50);
              FUN_012ab6b0(lStack_70,&uStack_50);
              iVar2 = iVar2 + -1;
            } while (iVar2 != 0);
          }
        }
        iStack_7c = iStack_7c + 1;
        iVar1 = iVar1 + -1;
      } while (iVar1 != 0);
    }
  }
  return;
}


//==== FUN_012ad390 @ 0x12ad390

void FUN_012ad390(undefined8 param_1,undefined8 param_2)

{
  undefined8 uVar1;
  undefined1 auStack_58 [40];
  undefined1 *puStack_30;
  longlong *plStack_20;
  
  puStack_30 = auStack_58;
  plStack_20 = (longlong *)FUN_00807970(&UNK_007f9948,1,&UNK_012ad434);
  uVar1 = FUN_00807db0(plStack_20);
  FUN_012ad700(param_1,uVar1);
  *(undefined1 *)((longlong)plStack_20 + 0x3a) = 0;
  (**(code **)(*plStack_20 + 0x88))(plStack_20,param_2);
  FUN_00410610(plStack_20);
  return;
}


//==== FUN_012ad410 @ 0x12ad410

void FUN_012ad410(undefined8 param_1,longlong param_2)

{
  FUN_00410610(*(undefined8 *)(param_2 + 0x38));
  return;
}


//==== FUN_012ad440 @ 0x12ad440

void FUN_012ad440(undefined8 param_1,undefined8 param_2)

{
  char cVar1;
  int iVar2;
  int iVar3;
  undefined8 uVar4;
  longlong lVar5;
  int iVar6;
  int iStack_54;
  undefined1 auStack_50 [32];
  
  iVar2 = FUN_012ac7f0();
  iStack_54 = 0;
  if (-1 < iVar2 + -1) {
    do {
      uVar4 = FUN_00814eb0(param_2,&UNK_012ad580);
      lVar5 = FUN_012ac800(param_1,iStack_54);
      FUN_00816b00(uVar4,&UNK_012ad594,*(undefined1 *)(lVar5 + 0x18));
      cVar1 = FUN_00410b00(lVar5,&UNK_0126d5e8);
      if (cVar1 != '\0') {
        FUN_008233e0(uVar4,&UNK_012ad5a8,lVar5 + 0x20);
        FUN_008233e0(uVar4,&UNK_012ad5bc,lVar5 + 0x40);
      }
      uVar4 = FUN_00814eb0(uVar4,&UNK_012ad5d0);
      iVar3 = FUN_012aba50();
      iVar6 = 0;
      if (-1 < iVar3 + -1) {
        do {
          FUN_012abc20(lVar5,auStack_50,iVar6);
          FUN_008233e0(uVar4,&UNK_012ad5e4,auStack_50);
          iVar6 = iVar6 + 1;
          iVar3 = iVar3 + -1;
        } while (iVar3 != 0);
      }
      iStack_54 = iStack_54 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


//==== FUN_012ad5f0 @ 0x12ad5f0

void FUN_012ad5f0(undefined8 param_1,undefined8 param_2)

{
  char cVar1;
  int iVar2;
  undefined4 uVar3;
  int iVar4;
  longlong lVar5;
  int iVar6;
  int iVar7;
  undefined1 auStack_50 [32];
  
  iVar2 = FUN_012ac840(param_1);
  FUN_00823590(param_2,iVar2);
  iVar6 = 0;
  if (-1 < iVar2 + -1) {
    do {
      lVar5 = FUN_012ac800(param_1,iVar6);
      FUN_00823590(param_2,*(undefined1 *)(lVar5 + 0x18));
      cVar1 = FUN_00410b00(lVar5,&UNK_0126d5e8);
      if (cVar1 != '\0') {
        FUN_00823620(param_2,lVar5 + 0x20);
        FUN_00823620(param_2,lVar5 + 0x40);
      }
      uVar3 = FUN_012aba50(lVar5);
      FUN_00823590(param_2,uVar3);
      iVar4 = FUN_012aba50();
      iVar7 = 0;
      if (-1 < iVar4 + -1) {
        do {
          FUN_012abc20(lVar5,auStack_50,iVar7);
          FUN_00823620(param_2,auStack_50);
          iVar7 = iVar7 + 1;
          iVar4 = iVar4 + -1;
        } while (iVar4 != 0);
      }
      iVar6 = iVar6 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


//==== FUN_012ad700 @ 0x12ad700

void FUN_012ad700(undefined8 param_1,longlong *param_2)

{
  char cVar1;
  int iVar2;
  int iVar3;
  longlong *plVar4;
  longlong lVar5;
  undefined8 uVar6;
  int iVar7;
  int iStack_54;
  undefined1 auStack_50 [32];
  
  iVar2 = FUN_012ac7f0();
  iStack_54 = 0;
  if (-1 < iVar2 + -1) {
    do {
      plVar4 = (longlong *)(**(code **)(*param_2 + 0xf0))(param_2,&UNK_012ad854);
      lVar5 = FUN_012ac800(param_1,iStack_54);
      (**(code **)(*plVar4 + 0x230))(plVar4,&UNK_012ad868,*(undefined1 *)(lVar5 + 0x18),0);
      cVar1 = FUN_00410b00(lVar5,&UNK_0126d5e8);
      if (cVar1 != '\0') {
        FUN_00822cc0(plVar4,&UNK_012ad87c,lVar5 + 0x20);
        FUN_00822cc0(plVar4,&UNK_012ad890,lVar5 + 0x40);
      }
      uVar6 = (**(code **)(*plVar4 + 0xf0))(plVar4,&UNK_012ad8a4);
      iVar3 = FUN_012aba50();
      iVar7 = 0;
      if (-1 < iVar3 + -1) {
        do {
          FUN_012abc20(lVar5,auStack_50,iVar7);
          FUN_00822cc0(uVar6,&UNK_012ad8b8,auStack_50);
          iVar7 = iVar7 + 1;
          iVar3 = iVar3 + -1;
        } while (iVar3 != 0);
      }
      iStack_54 = iStack_54 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


//==== FUN_012ad8c0 @ 0x12ad8c0

void FUN_012ad8c0(longlong param_1,int param_2)

{
  FUN_00523690(*(undefined8 *)(param_1 + 0x10),(longlong)param_2);
  return;
}


//==== FUN_012ad8e0 @ 0x12ad8e0

void FUN_012ad8e0(undefined8 param_1,double param_2)

{
  int iVar1;
  int iVar2;
  longlong lVar3;
  longlong lVar4;
  int iVar5;
  double dVar6;
  double dVar7;
  undefined1 auStack_190 [32];
  double dStack_170;
  double dStack_168;
  double dStack_160;
  double dStack_158;
  double dStack_150;
  double dStack_148;
  double dStack_140;
  double dStack_138;
  double dStack_130;
  double dStack_128;
  double dStack_120;
  double dStack_118;
  double dStack_110;
  double dStack_108;
  double dStack_100;
  double dStack_f8;
  double dStack_f0;
  double dStack_e8;
  double dStack_e0;
  double dStack_d8;
  double dStack_d0;
  double dStack_c8;
  double dStack_c0;
  double dStack_b8;
  double dStack_b0;
  double dStack_a8;
  double dStack_a0;
  double dStack_98;
  double dStack_90;
  double dStack_88;
  double dStack_80;
  double dStack_78;
  double dStack_70;
  
  iVar5 = 0;
  do {
    iVar2 = FUN_012ac7f0(param_1);
    if (iVar2 <= iVar5) {
      return;
    }
    dVar7 = 0.0;
    iVar2 = 1;
    lVar3 = FUN_012ac800(param_1,iVar5);
    while( true ) {
      iVar1 = FUN_012aba50(lVar3);
      if (iVar1 <= iVar2) goto code_r0x012adc6f;
      FUN_012abc20(lVar3,&dStack_80,iVar2 + -1);
      FUN_012abc20(lVar3,&dStack_98,iVar2);
      dVar6 = (double)FUN_0081cf50(&dStack_80,&dStack_98);
      dVar7 = dVar7 + dVar6;
      if (param_2 + *pdRam00000000032cbfd8 < dVar7) break;
      iVar2 = iVar2 + 1;
    }
    lVar4 = FUN_012ab710(lVar3,0);
    FUN_012ac8a0(param_1,iVar5,lVar4);
    FUN_012abc60(lVar4,iVar2 + 1);
    dStack_c8 = dStack_98 - dStack_80;
    dStack_c0 = dStack_90 - dStack_78;
    dStack_b8 = dStack_88 - dStack_70;
    dStack_e0 = dStack_c8 * (param_2 - (dVar7 - dVar6));
    dStack_d8 = dStack_c0 * (param_2 - (dVar7 - dVar6));
    dStack_d0 = dStack_b8 * (param_2 - (dVar7 - dVar6));
    dStack_f8 = dStack_e0 / dVar6;
    dStack_f0 = dStack_d8 / dVar6;
    dStack_e8 = dStack_d0 / dVar6;
    dStack_110 = dStack_80 + dStack_f8;
    dStack_108 = dStack_78 + dStack_f0;
    dStack_100 = dStack_70 + dStack_e8;
    FUN_012abf00(lVar4,iVar2,&dStack_110);
    if (*(char *)(lVar4 + 0x18) == '\x02') {
      FUN_012abc20(lVar4,&dStack_128,iVar2);
      dStack_b0 = dStack_128 - *(double *)(lVar4 + 0x20);
      dStack_a8 = dStack_120 - *(double *)(lVar4 + 0x28);
      dStack_a0 = dStack_118 - *(double *)(lVar4 + 0x30);
      dStack_130 = *(double *)(lVar4 + 0x38);
      dStack_140 = dStack_b0 * dStack_130;
      dStack_138 = dStack_a8 * dStack_130;
      dStack_130 = dStack_a0 * dStack_130;
      dStack_148 = (double)FUN_00821f30(&dStack_b0);
      dStack_158 = dStack_140 / dStack_148;
      dStack_150 = dStack_138 / dStack_148;
      dStack_148 = dStack_130 / dStack_148;
      dStack_170 = *(double *)(lVar4 + 0x20) + dStack_158;
      dStack_168 = *(double *)(lVar4 + 0x28) + dStack_150;
      dStack_160 = *(double *)(lVar4 + 0x30) + dStack_148;
      FUN_012abf00(lVar4,iVar2,&dStack_170);
    }
    for (; 1 < iVar2; iVar2 = iVar2 + -1) {
      FUN_0084a2a0(*(undefined8 *)(lVar3 + 0x10),0);
    }
    FUN_012abb70(lVar4,auStack_190);
    FUN_012abf00(lVar3,0,auStack_190);
code_r0x012adc6f:
    iVar5 = iVar5 + 1;
  } while( true );
}


//==== FUN_012adcc0 @ 0x12adcc0

void FUN_012adcc0(undefined8 param_1,undefined8 param_2)

{
  int iVar1;
  longlong *plVar2;
  int iVar3;
  
  iVar1 = FUN_012ac7f0();
  iVar3 = 0;
  if (-1 < iVar1 + -1) {
    do {
      plVar2 = (longlong *)FUN_012ac800(param_1,iVar3);
      (**(code **)(*plVar2 + 0x10))(plVar2,param_2);
      iVar3 = iVar3 + 1;
      iVar1 = iVar1 + -1;
    } while (iVar1 != 0);
  }
  return;
}


//==== FUN_012add20 @ 0x12add20

/* WARNING: Globals starting with '_' overlap smaller symbols at the same address */

undefined8 FUN_012add20(longlong param_1,int param_2)

{
  char cVar1;
  int iVar2;
  longlong lVar3;
  longlong lVar4;
  int iVar5;
  double dVar6;
  double dVar7;
  undefined1 auStack_f0 [24];
  ulonglong uStack_d8;
  ulonglong uStack_d0;
  ulonglong uStack_c8;
  undefined8 uStack_c0;
  undefined8 uStack_b8;
  undefined8 uStack_b0;
  ulonglong uStack_a8;
  ulonglong uStack_a0;
  ulonglong uStack_98;
  undefined1 auStack_90 [24];
  undefined1 auStack_78 [24];
  undefined8 auStack_60 [6];
  
  lVar3 = FUN_012ac800(param_1,param_2);
  iVar2 = FUN_012aba50(lVar3);
  if (2 < iVar2) {
    FUN_012abc20(lVar3,auStack_60,0);
    iVar2 = FUN_012aba50(lVar3);
    FUN_012abc20(lVar3,auStack_78,iVar2 / 2);
    iVar2 = FUN_012aba50(lVar3);
    FUN_012abc20(lVar3,auStack_90,iVar2 + -1);
    cVar1 = FUN_0081fde0(auStack_60,auStack_78,auStack_90,&uStack_c0,&uStack_a8);
    if (cVar1 != '\0') {
      dVar6 = (double)FUN_0081cf50(&uStack_c0,auStack_60);
      iVar2 = FUN_012aba50(lVar3);
      iVar2 = iVar2 + -2;
      iVar5 = 1;
      if (0 < iVar2) {
        do {
          FUN_012abc20(lVar3,auStack_f0,iVar5);
          dVar7 = (double)FUN_0081cf50(auStack_f0,&uStack_c0);
          if (*pdRam00000000032cbfd8 <= ABS(dVar7 - dVar6)) {
            return 0;
          }
          iVar5 = iVar5 + 1;
          iVar2 = iVar2 + -1;
        } while (iVar2 != 0);
      }
      lVar4 = FUN_012b7010(&UNK_0126da20,1,*(undefined8 *)(param_1 + 8));
      *(undefined8 *)(lVar4 + 0x20) = uStack_c0;
      *(undefined8 *)(lVar4 + 0x28) = uStack_b8;
      *(undefined8 *)(lVar4 + 0x30) = uStack_b0;
      uStack_c8 = (ulonglong)UNK_012adf20;
      uStack_d8 = uStack_a8 ^ uStack_c8;
      uStack_d0 = uStack_a0 ^ uStack_c8;
      uStack_c8 = uStack_98 ^ uStack_c8;
      *(ulonglong *)(lVar4 + 0x40) = uStack_d8;
      *(ulonglong *)(lVar4 + 0x48) = uStack_d0;
      *(ulonglong *)(lVar4 + 0x50) = uStack_c8;
      *(double *)(lVar4 + 0x38) = dVar6;
      FUN_00846e40(*(undefined8 *)(lVar4 + 0x10),*(undefined8 *)(lVar3 + 0x10));
      FUN_00523510(*(undefined8 *)(param_1 + 0x10),(longlong)param_2,lVar4);
    }
  }
                    /* WARNING: Read-only address (ram,0x012adf20) is written */
  return 0;
}


//==== FUN_012adf40 @ 0x12adf40

void FUN_012adf40(longlong param_1,undefined8 param_2)

{
  *(undefined8 *)(param_1 + 0x2b0) = param_2;
  FUN_01299d60();
  return;
}


//==== FUN_012adf60 @ 0x12adf60

void FUN_012adf60(longlong param_1,char param_2)

{
  if (*(char *)(param_1 + 0x298) != param_2) {
    *(char *)(param_1 + 0x298) = param_2;
    FUN_01299d60(param_1);
    FUN_012ae280(param_1);
  }
  return;
}


//==== FUN_012adf90 @ 0x12adf90

void FUN_012adf90(undefined8 param_1)

{
  FUN_0129b240(param_1);
  FUN_012ae280(param_1);
  return;
}


//==== FUN_012adfb0 @ 0x12adfb0

longlong FUN_012adfb0(longlong param_1,char param_2,longlong param_3)

{
  undefined8 *puVar1;
  undefined8 *puVar2;
  undefined1 *puVar3;
  longlong lStackX_8;
  undefined1 auStack_78 [40];
  undefined1 *puStack_50;
  undefined8 uStack_40;
  undefined8 uStack_38;
  undefined8 uStack_30;
  
  puStack_50 = auStack_78;
  lStackX_8 = param_1;
  puVar3 = auStack_78;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410fb0(param_1,param_2);
    puVar3 = puStack_50;
  }
  puStack_50 = puVar3;
  FUN_012994f0(lStackX_8,0,param_3);
  FUN_012af3b0(*(undefined8 *)(param_3 + 0x60),lStackX_8);
  *(undefined4 *)(lStackX_8 + 0x80) = 0xffffff;
  *(double *)(lStackX_8 + 0x2a8) = (double)fRam00000000030939dc;
  *(undefined8 *)(lStackX_8 + 0x2a0) = 0x3ff0000000000000;
  puVar2 = puRam00000000032c75e0;
  puVar1 = puRam00000000032c75e0 + 1;
  *(undefined8 *)(lStackX_8 + 0x48) = *puRam00000000032c75e0;
  *(undefined8 *)(lStackX_8 + 0x50) = *puVar1;
  *(undefined8 *)(lStackX_8 + 0x58) = puVar2[2];
  uStack_40 = 0;
  uStack_38 = 0;
  uStack_30 = 0xc059000000000000;
  FUN_012ae1c0(lStackX_8,&uStack_40);
  *(undefined1 *)(lStackX_8 + 0x298) = 1;
  *(undefined1 *)(lStackX_8 + 0x299) = 1;
  *(undefined1 *)(lStackX_8 + 0x2c8) = 1;
  *(undefined8 *)(lStackX_8 + 0x2d0) = 0x3fe0000000000000;
  *(undefined1 *)(lStackX_8 + 0x2d8) = 0;
  *(undefined4 *)(lStackX_8 + 0x2dc) = 0x100;
  *(undefined4 *)(lStackX_8 + 0x2e0) = 6;
  if (param_2 != '\0') {
    lStackX_8 = FUN_00410ff0(lStackX_8);
  }
  return lStackX_8;
}


