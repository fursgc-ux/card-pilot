// 各家银行 App 里"去哪截账单明细"的指引，核对页用。
// 按银行存，不按卡存：同一家银行的卡，截图路径是一样的。
// 核对页显示哪几家银行，由用户卡包里有哪些卡决定；卡包变了，这里跟着变。
// 数据可追溯：verified 表示路径有官方来源；没核实的写得笼统一些，不编造按钮名称，上线前逐个实测。

export interface BankGuide {
  steps: string[]; // 这家银行特有的步骤，后面会接一条所有银行通用的最后一步
  verified: boolean;
  source: string; // 路径来源；没核实的写"待实测"
}

// key 是卡库里的银行名（data/cards/cards.json 里的 bank）
const bankGuides: Record<string, BankGuide> = {
  工商银行: {
    steps: ["打开「工银e生活」App（工行信用卡官方 App）", "进入这张卡的账单，找到交易明细"],
    verified: false,
    source: "待实测：App Store 介绍确认有明细查询功能，具体按钮名称未核实",
  },
  建设银行: {
    steps: ["打开「中国建设银行」App，点「信用卡」", "点「账单查询」，选尾号对应的这张卡"],
    verified: true,
    source: "建设银行官方说明：登录建行手机银行，依次点击“信用卡”－“账单查询”",
  },
  中国银行: {
    steps: ["打开「缤纷生活」App（中行信用卡官方 App）", "进入查账，选这张卡的交易明细"],
    verified: false,
    source: "待实测：App Store 介绍确认有查账功能，具体按钮名称未核实",
  },
};

// 还没专门整理过的银行，给一个通用指引，保证卡包里的每家银行都有内容可看
export function guideForBank(bank: string): BankGuide {
  return (
    bankGuides[bank] ?? {
      steps: [`打开${bank}的信用卡 App 或手机银行`, "进入这张卡的账单，找到交易明细"],
      verified: false,
      source: "通用指引：这家银行还没有专门整理",
    }
  );
}

// 所有银行都一样的最后一步
export const commonLastStep = "翻到本月的交易（还没出账单的也算），截图；一屏放不下就往下滑，多截几张";
