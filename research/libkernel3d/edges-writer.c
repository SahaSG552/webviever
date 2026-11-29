//==== 0x12ad700 FUN_012ad700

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


//==== 0x12ad0b0 FUN_012ad0b0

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


