//==== 0x12a9dd0 FUN_012a9dd0

void FUN_012a9dd0(longlong param_1,undefined8 param_2)

{
  undefined1 uVar1;
  int iVar2;
  undefined8 uVar3;
  longlong lVar4;
  undefined8 *puVar5;
  undefined8 *puVar6;
  undefined8 auStack_1c8 [16];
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
  undefined8 uStack_a0;
  float fStack_94;
  float fStack_90;
  float fStack_8c;
  float fStack_88;
  float fStack_84;
  float fStack_80;
  float fStack_7c;
  float fStack_78;
  float fStack_74;
  float fStack_70;
  float fStack_6c;
  float fStack_68;
  float fStack_64;
  float fStack_60;
  float fStack_5c;
  float fStack_58;
  float fStack_54;
  float fStack_50;
  float fStack_4c;
  float fStack_48;
  float fStack_44;
  undefined4 uStack_40;
  undefined4 uStack_3c;
  undefined4 uStack_38;
  undefined4 uStack_34;
  undefined4 uStack_30;
  undefined4 uStack_2c;
  
  uStack_a0 = 0;
  FUN_008675c0(param_2,&uStack_a0);
  lVar4 = *(longlong *)(*(longlong *)(param_1 + 8) + 0x30);
  if (lVar4 != 0) {
    uVar3 = FUN_012b4070(*(undefined8 *)(*(longlong *)(lVar4 + 0x28) + 0x58),uStack_a0);
    *(undefined8 *)(param_1 + 0x10) = uVar3;
  }
  FUN_008695d0(param_2,auStack_1c8);
  puVar5 = auStack_1c8;
  puVar6 = (undefined8 *)(*(longlong *)(param_1 + 0x20) + 0x18);
  for (lVar4 = 0x10; lVar4 != 0; lVar4 = lVar4 + -1) {
    *puVar6 = *puVar5;
    puVar5 = puVar5 + 1;
    puVar6 = puVar6 + 1;
  }
  uVar1 = FUN_00867440(param_2);
  *(undefined1 *)(param_1 + 0x28) = uVar1;
  FUN_012a9a30();
  iVar2 = FUN_00867580();
  if (-1 < iVar2 + -1) {
    do {
      lVar4 = FUN_012a9270(param_1);
      FUN_008686c0(param_2,&fStack_94,8);
      dStack_b8 = (double)fStack_94;
      dStack_b0 = (double)fStack_90;
      dStack_a8 = (double)fStack_8c;
      *(double *)(lVar4 + 0x10) = dStack_b8;
      *(double *)(lVar4 + 0x18) = dStack_b0;
      *(double *)(lVar4 + 0x20) = dStack_a8;
      dStack_d0 = (double)fStack_88;
      dStack_c8 = (double)fStack_84;
      dStack_c0 = (double)fStack_80;
      *(double *)(lVar4 + 0x28) = dStack_d0;
      *(double *)(lVar4 + 0x30) = dStack_c8;
      *(double *)(lVar4 + 0x38) = dStack_c0;
      dStack_e8 = (double)fStack_7c;
      dStack_e0 = (double)fStack_78;
      dStack_d8 = (double)fStack_74;
      *(double *)(lVar4 + 0x40) = dStack_e8;
      *(double *)(lVar4 + 0x48) = dStack_e0;
      *(double *)(lVar4 + 0x50) = dStack_d8;
      dStack_100 = (double)fStack_70;
      dStack_f8 = (double)fStack_6c;
      dStack_f0 = (double)fStack_68;
      *(double *)(lVar4 + 0x70) = dStack_100;
      *(double *)(lVar4 + 0x78) = dStack_f8;
      *(double *)(lVar4 + 0x80) = dStack_f0;
      dStack_118 = (double)fStack_64;
      dStack_110 = (double)fStack_60;
      dStack_108 = (double)fStack_5c;
      *(double *)(lVar4 + 0x88) = dStack_118;
      *(double *)(lVar4 + 0x90) = dStack_110;
      *(double *)(lVar4 + 0x98) = dStack_108;
      dStack_130 = (double)fStack_58;
      dStack_128 = (double)fStack_54;
      dStack_120 = (double)fStack_50;
      *(double *)(lVar4 + 0xa0) = dStack_130;
      *(double *)(lVar4 + 0xa8) = dStack_128;
      *(double *)(lVar4 + 0xb0) = dStack_120;
      dStack_148 = (double)fStack_4c;
      dStack_140 = (double)fStack_48;
      dStack_138 = (double)fStack_44;
      *(double *)(lVar4 + 0x58) = dStack_148;
      *(double *)(lVar4 + 0x60) = dStack_140;
      *(double *)(lVar4 + 0x68) = dStack_138;
      *(undefined4 *)(lVar4 + 0xb8) = uStack_40;
      *(undefined4 *)(lVar4 + 0xbc) = uStack_3c;
      *(undefined4 *)(lVar4 + 0xc0) = uStack_38;
      *(undefined4 *)(lVar4 + 0xc4) = uStack_34;
      *(undefined4 *)(lVar4 + 200) = uStack_30;
      *(undefined4 *)(lVar4 + 0xcc) = uStack_2c;
      uVar1 = FUN_00867440(param_2);
      *(undefined1 *)(lVar4 + 0xd0) = uVar1;
      uVar1 = FUN_00867440(param_2);
      *(undefined1 *)(lVar4 + 0xd1) = uVar1;
      uVar1 = FUN_00867440(param_2);
      *(undefined1 *)(lVar4 + 0xd2) = uVar1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  FUN_00413cc0(&uStack_a0);
  return;
}


//==== 0x12aa140 FUN_012aa140

void FUN_012aa140(longlong param_1,longlong *param_2)

{
  undefined1 uVar1;
  char cVar2;
  int iVar3;
  undefined8 uVar4;
  longlong lVar5;
  undefined8 uStack_168;
  undefined8 uStack_160;
  undefined8 uStack_158;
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
  undefined8 uStack_a0;
  uint uStack_98;
  float fStack_94;
  float fStack_90;
  float fStack_8c;
  float fStack_88;
  float fStack_84;
  float fStack_80;
  float fStack_7c;
  float fStack_78;
  float fStack_74;
  float fStack_70;
  float fStack_6c;
  float fStack_68;
  float fStack_64;
  float fStack_60;
  float fStack_5c;
  float fStack_58;
  float fStack_54;
  float fStack_50;
  float fStack_4c;
  float fStack_48;
  float fStack_44;
  undefined4 uStack_40;
  undefined4 uStack_3c;
  undefined4 uStack_38;
  undefined4 uStack_34;
  undefined4 uStack_30;
  undefined4 uStack_2c;
  
  uStack_a0 = 0;
  FUN_008234d0(param_2,&uStack_a0);
  lVar5 = *(longlong *)(*(longlong *)(param_1 + 8) + 0x30);
  if (lVar5 != 0) {
    uVar4 = FUN_012b4070(*(undefined8 *)(*(longlong *)(lVar5 + 0x28) + 0x58),uStack_a0);
    *(undefined8 *)(param_1 + 0x10) = uVar4;
  }
  (**(code **)(*param_2 + 0x30))(param_2,*(longlong *)(param_1 + 0x20) + 0x18,0x80);
  uVar1 = FUN_00823470(param_2);
  *(undefined1 *)(param_1 + 0x28) = uVar1;
  FUN_012a9a30();
  iVar3 = FUN_008234a0();
  if (-1 < iVar3 + -1) {
    do {
      lVar5 = FUN_012a9270(param_1);
      (**(code **)(*param_2 + 0x30))(param_2,&fStack_94,0x6c);
      dStack_b8 = (double)fStack_94;
      dStack_b0 = (double)fStack_90;
      dStack_a8 = (double)fStack_8c;
      *(double *)(lVar5 + 0x10) = dStack_b8;
      *(double *)(lVar5 + 0x18) = dStack_b0;
      *(double *)(lVar5 + 0x20) = dStack_a8;
      dStack_d0 = (double)fStack_88;
      dStack_c8 = (double)fStack_84;
      dStack_c0 = (double)fStack_80;
      *(double *)(lVar5 + 0x28) = dStack_d0;
      *(double *)(lVar5 + 0x30) = dStack_c8;
      *(double *)(lVar5 + 0x38) = dStack_c0;
      dStack_e8 = (double)fStack_7c;
      dStack_e0 = (double)fStack_78;
      dStack_d8 = (double)fStack_74;
      *(double *)(lVar5 + 0x40) = dStack_e8;
      *(double *)(lVar5 + 0x48) = dStack_e0;
      *(double *)(lVar5 + 0x50) = dStack_d8;
      dStack_100 = (double)fStack_70;
      dStack_f8 = (double)fStack_6c;
      dStack_f0 = (double)fStack_68;
      *(double *)(lVar5 + 0x70) = dStack_100;
      *(double *)(lVar5 + 0x78) = dStack_f8;
      *(double *)(lVar5 + 0x80) = dStack_f0;
      dStack_118 = (double)fStack_64;
      dStack_110 = (double)fStack_60;
      dStack_108 = (double)fStack_5c;
      *(double *)(lVar5 + 0x88) = dStack_118;
      *(double *)(lVar5 + 0x90) = dStack_110;
      *(double *)(lVar5 + 0x98) = dStack_108;
      dStack_130 = (double)fStack_58;
      dStack_128 = (double)fStack_54;
      dStack_120 = (double)fStack_50;
      *(double *)(lVar5 + 0xa0) = dStack_130;
      *(double *)(lVar5 + 0xa8) = dStack_128;
      *(double *)(lVar5 + 0xb0) = dStack_120;
      dStack_148 = (double)fStack_4c;
      dStack_140 = (double)fStack_48;
      dStack_138 = (double)fStack_44;
      *(double *)(lVar5 + 0x58) = dStack_148;
      *(double *)(lVar5 + 0x60) = dStack_140;
      *(double *)(lVar5 + 0x68) = dStack_138;
      if (*(char *)(*(longlong *)(*(longlong *)(*(longlong *)(param_1 + 8) + 0x28) + 8) + 0x220) !=
          '\0') {
        cVar2 = FUN_0081b6a0(lVar5 + 0x58);
        if (cVar2 != '\0') {
          FUN_0081ffd0(&uStack_168,lVar5 + 0x10,lVar5 + 0x28,lVar5 + 0x40);
          *(undefined8 *)(lVar5 + 0x58) = uStack_168;
          *(undefined8 *)(lVar5 + 0x60) = uStack_160;
          *(undefined8 *)(lVar5 + 0x68) = uStack_158;
        }
        cVar2 = FUN_0081b6a0(lVar5 + 0x70);
        if (cVar2 != '\0') {
          *(undefined8 *)(lVar5 + 0x70) = *(undefined8 *)(lVar5 + 0x58);
          *(undefined8 *)(lVar5 + 0x78) = *(undefined8 *)(lVar5 + 0x60);
          *(undefined8 *)(lVar5 + 0x80) = *(undefined8 *)(lVar5 + 0x68);
        }
        cVar2 = FUN_0081b6a0(lVar5 + 0x88);
        if (cVar2 != '\0') {
          *(undefined8 *)(lVar5 + 0x88) = *(undefined8 *)(lVar5 + 0x58);
          *(undefined8 *)(lVar5 + 0x90) = *(undefined8 *)(lVar5 + 0x60);
          *(undefined8 *)(lVar5 + 0x98) = *(undefined8 *)(lVar5 + 0x68);
        }
        cVar2 = FUN_0081b6a0(lVar5 + 0xa0);
        if (cVar2 != '\0') {
          *(undefined8 *)(lVar5 + 0xa0) = *(undefined8 *)(lVar5 + 0x58);
          *(undefined8 *)(lVar5 + 0xa8) = *(undefined8 *)(lVar5 + 0x60);
          *(undefined8 *)(lVar5 + 0xb0) = *(undefined8 *)(lVar5 + 0x68);
        }
      }
      *(undefined4 *)(lVar5 + 0xb8) = uStack_40;
      *(undefined4 *)(lVar5 + 0xbc) = uStack_3c;
      *(undefined4 *)(lVar5 + 0xc0) = uStack_38;
      *(undefined4 *)(lVar5 + 0xc4) = uStack_34;
      *(undefined4 *)(lVar5 + 200) = uStack_30;
      *(undefined4 *)(lVar5 + 0xcc) = uStack_2c;
      (**(code **)(*param_2 + 0x30))(param_2,&uStack_98,4);
      if ((uStack_98 & 1) != 0) {
        *(undefined1 *)(lVar5 + 0xd0) = 1;
      }
      if ((uStack_98 & 2) != 0) {
        *(undefined1 *)(lVar5 + 0xd1) = 1;
      }
      if ((uStack_98 & 4) != 0) {
        *(undefined1 *)(lVar5 + 0xd2) = 1;
      }
      iVar3 = iVar3 + -1;
    } while (iVar3 != 0);
  }
  FUN_00413cc0(&uStack_a0);
  return;
}


//==== 0x12aa660 FUN_012aa660

void FUN_012aa660(longlong param_1,undefined8 param_2)

{
  undefined4 uVar1;
  int iVar2;
  longlong lVar3;
  int iVar4;
  undefined8 uStack_a4;
  float fStack_9c;
  undefined8 uStack_98;
  float fStack_90;
  undefined8 uStack_8c;
  float fStack_84;
  undefined8 uStack_80;
  float fStack_78;
  undefined8 uStack_74;
  float fStack_6c;
  undefined8 uStack_68;
  float fStack_60;
  undefined8 uStack_5c;
  float fStack_54;
  undefined4 uStack_50;
  undefined4 uStack_4c;
  undefined4 uStack_48;
  undefined4 uStack_44;
  undefined4 uStack_40;
  undefined4 uStack_3c;
  
  if (*(longlong *)(param_1 + 0x10) == 0) {
    FUN_008678d0(param_2,0);
  }
  else {
    FUN_008678d0(param_2,*(undefined8 *)(*(longlong *)(param_1 + 0x10) + 8));
  }
  FUN_00869440(param_2,*(longlong *)(param_1 + 0x20) + 0x18);
  FUN_00867660(param_2,*(undefined1 *)(param_1 + 0x28));
  uVar1 = FUN_012a9d50(param_1);
  FUN_00867880(param_2,uVar1);
  iVar2 = FUN_012a9d50();
  iVar4 = 0;
  if (-1 < iVar2 + -1) {
    do {
      lVar3 = FUN_012a9d60(param_1,iVar4);
      fStack_9c = (float)*(double *)(lVar3 + 0x20);
      uStack_a4 = CONCAT44((float)*(double *)(lVar3 + 0x18),(float)*(double *)(lVar3 + 0x10));
      fStack_90 = (float)*(double *)(lVar3 + 0x38);
      uStack_98 = CONCAT44((float)*(double *)(lVar3 + 0x30),(float)*(double *)(lVar3 + 0x28));
      fStack_84 = (float)*(double *)(lVar3 + 0x50);
      uStack_8c = CONCAT44((float)*(double *)(lVar3 + 0x48),(float)*(double *)(lVar3 + 0x40));
      fStack_78 = (float)*(double *)(lVar3 + 0x80);
      uStack_80 = CONCAT44((float)*(double *)(lVar3 + 0x78),(float)*(double *)(lVar3 + 0x70));
      fStack_6c = (float)*(double *)(lVar3 + 0x98);
      uStack_74 = CONCAT44((float)*(double *)(lVar3 + 0x90),(float)*(double *)(lVar3 + 0x88));
      fStack_60 = (float)*(double *)(lVar3 + 0xb0);
      uStack_68 = CONCAT44((float)*(double *)(lVar3 + 0xa8),(float)*(double *)(lVar3 + 0xa0));
      fStack_54 = (float)*(double *)(lVar3 + 0x68);
      uStack_5c = CONCAT44((float)*(double *)(lVar3 + 0x60),(float)*(double *)(lVar3 + 0x58));
      uStack_50 = *(undefined4 *)(lVar3 + 0xb8);
      uStack_4c = *(undefined4 *)(lVar3 + 0xbc);
      uStack_48 = *(undefined4 *)(lVar3 + 0xc0);
      uStack_44 = *(undefined4 *)(lVar3 + 0xc4);
      uStack_40 = *(undefined4 *)(lVar3 + 200);
      uStack_3c = *(undefined4 *)(lVar3 + 0xcc);
      FUN_008692e0(param_2,&uStack_a4,8);
      FUN_00867660(param_2,*(undefined1 *)(lVar3 + 0xd0));
      FUN_00867660(param_2,*(undefined1 *)(lVar3 + 0xd1));
      FUN_00867660(param_2,*(undefined1 *)(lVar3 + 0xd2));
      iVar4 = iVar4 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


//==== 0x12aa930 FUN_012aa930

void FUN_012aa930(longlong param_1,longlong *param_2)

{
  undefined4 uVar1;
  int iVar2;
  longlong lVar3;
  int iVar4;
  uint uStack_a8;
  undefined8 uStack_a4;
  float fStack_9c;
  undefined8 uStack_98;
  float fStack_90;
  undefined8 uStack_8c;
  float fStack_84;
  undefined8 uStack_80;
  float fStack_78;
  undefined8 uStack_74;
  float fStack_6c;
  undefined8 uStack_68;
  float fStack_60;
  undefined8 uStack_5c;
  float fStack_54;
  undefined4 uStack_50;
  undefined4 uStack_4c;
  undefined4 uStack_48;
  undefined4 uStack_44;
  undefined4 uStack_40;
  undefined4 uStack_3c;
  
  if (*(longlong *)(param_1 + 0x10) == 0) {
    FUN_008235c0(param_2,0);
  }
  else {
    FUN_008235c0(param_2,*(undefined8 *)(*(longlong *)(param_1 + 0x10) + 8));
  }
  (**(code **)(*param_2 + 0x38))(param_2,*(longlong *)(param_1 + 0x20) + 0x18,0x80);
  FUN_00823560(param_2,*(undefined1 *)(param_1 + 0x28));
  uVar1 = FUN_012a9d50(param_1);
  FUN_00823590(param_2,uVar1);
  iVar2 = FUN_012a9d50();
  iVar4 = 0;
  if (-1 < iVar2 + -1) {
    do {
      lVar3 = FUN_012a9d60(param_1,iVar4);
      fStack_9c = (float)*(double *)(lVar3 + 0x20);
      uStack_a4 = CONCAT44((float)*(double *)(lVar3 + 0x18),(float)*(double *)(lVar3 + 0x10));
      fStack_90 = (float)*(double *)(lVar3 + 0x38);
      uStack_98 = CONCAT44((float)*(double *)(lVar3 + 0x30),(float)*(double *)(lVar3 + 0x28));
      fStack_84 = (float)*(double *)(lVar3 + 0x50);
      uStack_8c = CONCAT44((float)*(double *)(lVar3 + 0x48),(float)*(double *)(lVar3 + 0x40));
      fStack_78 = (float)*(double *)(lVar3 + 0x80);
      uStack_80 = CONCAT44((float)*(double *)(lVar3 + 0x78),(float)*(double *)(lVar3 + 0x70));
      fStack_6c = (float)*(double *)(lVar3 + 0x98);
      uStack_74 = CONCAT44((float)*(double *)(lVar3 + 0x90),(float)*(double *)(lVar3 + 0x88));
      fStack_60 = (float)*(double *)(lVar3 + 0xb0);
      uStack_68 = CONCAT44((float)*(double *)(lVar3 + 0xa8),(float)*(double *)(lVar3 + 0xa0));
      fStack_54 = (float)*(double *)(lVar3 + 0x68);
      uStack_5c = CONCAT44((float)*(double *)(lVar3 + 0x60),(float)*(double *)(lVar3 + 0x58));
      uStack_50 = *(undefined4 *)(lVar3 + 0xb8);
      uStack_4c = *(undefined4 *)(lVar3 + 0xbc);
      uStack_48 = *(undefined4 *)(lVar3 + 0xc0);
      uStack_44 = *(undefined4 *)(lVar3 + 0xc4);
      uStack_40 = *(undefined4 *)(lVar3 + 200);
      uStack_3c = *(undefined4 *)(lVar3 + 0xcc);
      (**(code **)(*param_2 + 0x38))(param_2,&uStack_a4,0x6c);
      uStack_a8 = (uint)(*(char *)(lVar3 + 0xd0) != '\0');
      if (*(char *)(lVar3 + 0xd1) != '\0') {
        uStack_a8 = uStack_a8 | 2;
      }
      if (*(char *)(lVar3 + 0xd2) != '\0') {
        uStack_a8 = uStack_a8 | 4;
      }
      (**(code **)(*param_2 + 0x38))(param_2,&uStack_a8,4);
      iVar4 = iVar4 + 1;
      iVar2 = iVar2 + -1;
    } while (iVar2 != 0);
  }
  return;
}


