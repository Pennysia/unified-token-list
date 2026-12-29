/**
 * Pennysia Unified Perps Asset Registry (SSOT v1) served via `GET /private/v1/perps/assets`.
 *
 * Scope: Canonical identity, cross-exchange symbol aliases, contract multipliers, categories,
 * display names, verified logos, macro flag/commodity emblems, and explicit Spot mint links for
 * perpetual futures underlyings. Live trading state (mark/index prices, funding, OI, L2 books,
 * fees, leverage) stays strictly real-time on UPB's server.
 */

export type PerpAssetCategory =
  | "crypto"
  | "stocks"
  | "commodities"
  | "fx"
  | "indices";

export type PerpAssetEmblemKind =
  | "fx"
  | "gold"
  | "silver"
  | "copper"
  | "platinum"
  | "oil"
  | "gas"
  | "index"
  | "equity";

export type PerpFlagCode =
  | "eu"
  | "gb"
  | "jp"
  | "ch"
  | "au"
  | "ca"
  | "mx"
  | "nz"
  | "kr"
  | "us";

export interface PerpAssetAlias {
  readonly key: string;
  readonly mult: number;
}

export interface PerpAssetEmblem {
  readonly glyph: string;
  readonly kind: PerpAssetEmblemKind;
  readonly flag?: PerpFlagCode;
  readonly quoteFlag?: PerpFlagCode;
}

export interface PerpAssetEntry {
  readonly symbol: string;
  readonly name: string;
  readonly category: PerpAssetCategory;
  readonly logoUrl: string | null;
  readonly emblem: PerpAssetEmblem | null;
  /** Optional explicit Solana SPL mint when Spot symbol collides or differs (e.g. METADAO -> META mint). */
  readonly spotMint?: string;
}

export interface PennysiaPerpsAssetsPayload {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly etag: string;
  readonly count: number;
  readonly aliases: Readonly<Record<string, PerpAssetAlias>>;
  readonly assets: Readonly<Record<string, PerpAssetEntry>>;
}

export const PERPS_ASSETS_VERSION = "2026-12-30.2";
const SELF_PERP_ICON_BASE = "https://tokens.pennysia.com/perps";
const perpSvg = (slug: string): string => `${SELF_PERP_ICON_BASE}/${slug}.svg`;

/** Cross-exchange 1:1 symbol aliases & 1000x meme contract normalizations. */
export const PERP_ALIASES: Readonly<Record<string, PerpAssetAlias>> = {
  GOLD: { key: "XAU", mult: 1 },
  SILVER: { key: "XAG", mult: 1 },
  XCU: { key: "COPPER", mult: 1 },
  XPT: { key: "PLATINUM", mult: 1 },
  PALLADIUM: { key: "XPD", mult: 1 },
  CL: { key: "WTI", mult: 1 },
  WTIOIL: { key: "WTI", mult: 1 },
  BZ: { key: "BRENT", mult: 1 },
  BRENTOIL: { key: "BRENT", mult: 1 },
  SP500: { key: "US500", mult: 1 },
  XYZ100: { key: "US100", mult: 1 },
  SPACEX: { key: "SPCX", mult: 1 },
  GRAM: { key: "TON", mult: 1 },
  SKHYNIXUSD: { key: "SKHYNIX", mult: 1 },
  SAMSUNGUSD: { key: "SAMSUNG", mult: 1 },
  HYUNDAIUSD: { key: "HYUNDAI", mult: 1 },
  PRL: { key: "PEARL", mult: 1 },
  VARIATIONAL: { key: "VAR", mult: 1 },
  EUR: { key: "EURUSD", mult: 1 },
  GBP: { key: "GBPUSD", mult: 1 },
  AUD: { key: "AUDUSD", mult: 1 },
  NZD: { key: "NZDUSD", mult: 1 },
  KBONK: { key: "BONK", mult: 1000 },
  "1000BONK": { key: "BONK", mult: 1000 },
  KPEPE: { key: "PEPE", mult: 1000 },
  "1000PEPE": { key: "PEPE", mult: 1000 },
  KSHIB: { key: "SHIB", mult: 1000 },
  "1000SHIB": { key: "SHIB", mult: 1000 },
  KFLOKI: { key: "FLOKI", mult: 1000 },
  "1000FLOKI": { key: "FLOKI", mult: 1000 },
  "1000NOT": { key: "NOT", mult: 1000 },
  "1000LUNC": { key: "LUNC", mult: 1000 },
  KNEIRO: { key: "NEIRO", mult: 1000 },
};

const CRYPTO_LOGOS: Readonly<Record<string, [string, string, string?]>> = {
  BTC: ["Bitcoin", "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png"],
  ETH: ["Ethereum", "https://coin-images.coingecko.com/coins/images/279/large/ethereum.png"],
  BNB: ["BNB", "https://coin-images.coingecko.com/coins/images/825/large/bnb-icon2_2x.png"],
  XRP: ["XRP", "https://coin-images.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png"],
  TRX: ["TRON", "https://coin-images.coingecko.com/coins/images/1094/large/photo_2026-04-13_09-59-16.png"],
  HYPE: ["Hyperliquid", "https://coin-images.coingecko.com/coins/images/50882/large/hyperliquid.jpg"],
  ZEC: ["Zcash", "https://coin-images.coingecko.com/coins/images/486/large/Brandmark-Yellow_%281%29.png"],
  XMR: ["Monero", "https://coin-images.coingecko.com/coins/images/69/large/monero_logo.png"],
  DOGE: ["Dogecoin", "https://coin-images.coingecko.com/coins/images/5/large/dogecoin.png"],
  ADA: ["Cardano", "https://coin-images.coingecko.com/coins/images/975/large/cardano.png"],
  XLM: ["Stellar", "https://coin-images.coingecko.com/coins/images/100/large/fmpFRHHQ_400x400.jpg"],
  BCH: ["Bitcoin Cash", "https://coin-images.coingecko.com/coins/images/780/large/bitcoin-cash-circle.png"],
  LTC: ["Litecoin", "https://coin-images.coingecko.com/coins/images/2/large/litecoin.png"],
  NEAR: ["NEAR Protocol", "https://coin-images.coingecko.com/coins/images/10365/large/near.jpg"],
  UNI: ["Uniswap", "https://coin-images.coingecko.com/coins/images/12504/large/uniswap-logo.png"],
  AVAX: ["Avalanche", "https://coin-images.coingecko.com/coins/images/12559/large/Avalanche_Circle_RedWhite_Trans.png"],
  SUI: ["Sui", "https://coin-images.coingecko.com/coins/images/26375/large/sui-ocean-square.png"],
  TON: ["Toncoin", "https://coin-images.coingecko.com/coins/images/17980/large/Gram_Circular_Badge.png"],
  TAO: ["Bittensor", "https://coin-images.coingecko.com/coins/images/28452/large/ARUsPeNQ_400x400.jpeg"],
  SHIB: ["Shiba Inu", "https://coin-images.coingecko.com/coins/images/11939/large/shiba.png"],
  ENA: ["Ethena", "https://coin-images.coingecko.com/coins/images/36530/large/ethena.png"],
  PEPE: ["Pepe", "https://coin-images.coingecko.com/coins/images/29850/large/pepe-token.jpeg"],
  AAVE: ["Aave", "https://coin-images.coingecko.com/coins/images/12645/large/aave-token-round.png"],
  WLD: ["Worldcoin", "https://coin-images.coingecko.com/coins/images/31069/large/worldcoin.jpeg"],
  DOT: ["Polkadot", "https://coin-images.coingecko.com/coins/images/12171/large/polkadot.jpg"],
  ICP: ["Internet Computer", "https://coin-images.coingecko.com/coins/images/14495/large/Internet_Computer_logo.png"],
  ONDO: ["Ondo", "https://coin-images.coingecko.com/coins/images/26580/large/ONDO.png"],
  ARB: ["Arbitrum", "https://coin-images.coingecko.com/coins/images/16547/large/arb.jpg"],
  STRK: ["Starknet", "https://coin-images.coingecko.com/coins/images/26433/large/starknet.png"],
  ZRO: ["LayerZero", "https://coin-images.coingecko.com/coins/images/28206/large/ftxG9_TJ_400x400.jpeg"],
  FIL: ["Filecoin", "https://coin-images.coingecko.com/coins/images/12817/large/filecoin.png"],
  DRV: ["Derive", "https://coin-images.coingecko.com/coins/images/52889/large/Token_Logo.png"],
  TIA: ["Celestia", "https://coin-images.coingecko.com/coins/images/31967/large/tia.jpg"],
  CRV: ["Curve DAO", "https://coin-images.coingecko.com/coins/images/12124/large/Curve.png"],
  LDO: ["Lido DAO", "https://coin-images.coingecko.com/coins/images/13573/large/Lido_DAO.png"],
  FET: ["ASI Alliance (FET)", "https://coin-images.coingecko.com/coins/images/5681/large/ASI.png"],
  BONK: ["Bonk", "https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg"],
  OP: ["Optimism", "https://coin-images.coingecko.com/coins/images/25244/large/Token.png"],
  GMX: ["GMX", "https://coin-images.coingecko.com/coins/images/18323/large/arbit.png"],
  ZK: ["ZKsync", "https://coin-images.coingecko.com/coins/images/38043/large/ZKTokenBlack.png"],
  AERO: ["Aerodrome Finance", "https://coin-images.coingecko.com/coins/images/31745/large/token.png"],
  NMR: ["Numeraire", "https://coin-images.coingecko.com/coins/images/752/large/numeraire.png"],
  KAITO: ["KAITO", "https://coin-images.coingecko.com/coins/images/54411/large/Qm4DW488_400x400.jpg"],
  BNC: ["Bifrost", "https://coin-images.coingecko.com/coins/images/19259/large/bifrost.png"],
  "0G": ["0G", "https://coin-images.coingecko.com/coins/images/69096/large/0G_1024x1024_Circular_Outlined.png"],
  ALGO: ["Algorand", "https://coin-images.coingecko.com/coins/images/4380/large/download.png"],
  APT: ["Aptos", "https://coin-images.coingecko.com/coins/images/26455/large/Aptos-Network-Profile-Picture_%281%29.png"],
  AR: ["Arweave", "https://coin-images.coingecko.com/coins/images/4343/large/oRt6SiEN_400x400.jpg"],
  ATOM: ["Cosmos Hub", "https://coin-images.coingecko.com/coins/images/1481/large/cosmos_hub.png"],
  AVNT: ["Avantis", "https://coin-images.coingecko.com/coins/images/68972/large/Verantalogo.png"],
  AXS: ["Axie Infinity", "https://coin-images.coingecko.com/coins/images/13029/large/axie_infinity_logo.png"],
  AZTEC: ["Aztec", "https://coin-images.coingecko.com/coins/images/70681/large/aztec.png"],
  BABY: ["Babylon", "https://coin-images.coingecko.com/coins/images/55092/large/Baby-Symbol-Mint_%281%29.png"],
  BANANA: ["Banana Gun", "https://coin-images.coingecko.com/coins/images/31744/large/bg-logo-coingecko-200.png"],
  BERA: ["Berachain", "https://coin-images.coingecko.com/coins/images/25235/large/BERA.png"],
  BIGTIME: ["Big Time", "https://coin-images.coingecko.com/coins/images/32251/large/-6136155493475923781_121.jpg"],
  BSV: ["Bitcoin SV", "https://coin-images.coingecko.com/coins/images/6799/large/BSV.png"],
  CAP: ["Cap", "https://coin-images.coingecko.com/coins/images/102174107/large/cap.jpg"],
  CC: ["Canton", "https://coin-images.coingecko.com/coins/images/70468/large/Canton-Ticker_%281%29.png"],
  COMP: ["Compound", "https://coin-images.coingecko.com/coins/images/10775/large/COMP.png"],
  CRO: ["Cronos", "https://coin-images.coingecko.com/coins/images/7310/large/CRO.png"],
  DASH: ["Dash", "https://coin-images.coingecko.com/coins/images/19/large/dash-logo.png"],
  DATA: ["Data Network", "https://coin-images.coingecko.com/coins/images/54035/large/CMC_%281%29.png"],
  DYDX: ["dYdX", "https://coin-images.coingecko.com/coins/images/32594/large/dydx.png"],
  EIGEN: ["EigenCloud", "https://coin-images.coingecko.com/coins/images/37441/large/eigencloud.jpg"],
  ENS: ["Ethereum Name Service", "https://coin-images.coingecko.com/coins/images/19785/large/ENS.jpg"],
  ETC: ["Ethereum Classic", "https://coin-images.coingecko.com/coins/images/453/large/ethereum-classic-logo.png"],
  ETHFI: ["Ether.fi", "https://coin-images.coingecko.com/coins/images/35958/large/etherfi.jpeg"],
  FF: ["Falcon Finance", "https://coin-images.coingecko.com/coins/images/69121/large/ff.png"],
  FLOKI: ["FLOKI", "https://coin-images.coingecko.com/coins/images/16746/large/PNG_image.png"],
  FOLKS: ["Folks Finance", "https://coin-images.coingecko.com/coins/images/70268/large/1000331462.png"],
  GRASS: ["Grass", "https://coin-images.coingecko.com/coins/images/40094/large/Grass.jpg"],
  HBAR: ["Hedera", "https://coin-images.coingecko.com/coins/images/3688/large/hbar.png"],
  HYPER: ["Hyperlane", "https://coin-images.coingecko.com/coins/images/55298/large/Hyperlane.png"],
  IMX: ["Immutable", "https://coin-images.coingecko.com/coins/images/17233/large/immutableX-symbol-BLK-RGB.png"],
  KAS: ["Kaspa", "https://coin-images.coingecko.com/coins/images/25751/large/kaspa-icon-exchanges.png"],
  LINEA: ["Linea", "https://coin-images.coingecko.com/coins/images/68507/large/linea-logo.jpeg"],
  MEME: ["Memecoin", "https://coin-images.coingecko.com/coins/images/32528/large/memecoin_%282%29.png"],
  MNT: ["Mantle", "https://coin-images.coingecko.com/coins/images/30980/large/MNT_Token_Logo.png"],
  MOVE: ["Movement", "https://coin-images.coingecko.com/coins/images/39345/large/movement-testnet-token.png"],
  NIGHT: ["Midnight", "https://coin-images.coingecko.com/coins/images/71015/large/midnight.png"],
  NIL: ["Nillion", "https://coin-images.coingecko.com/coins/images/39082/large/nillion.jpg"],
  NOT: ["Notcoin", "https://coin-images.coingecko.com/coins/images/33453/large/rFmThDiD_400x400.jpg"],
  PENDLE: ["Pendle", "https://coin-images.coingecko.com/coins/images/15069/large/Pendle_Logo_Normal-03.png"],
  POL: ["Polygon (POL)", "https://coin-images.coingecko.com/coins/images/32440/large/pol.png"],
  POPCAT: ["Popcat", "https://coin-images.coingecko.com/coins/images/33760/large/image.jpg"],
  PYTH: ["Pyth Network", "https://coin-images.coingecko.com/coins/images/31924/large/pyth.png"],
  RIVER: ["River", "https://coin-images.coingecko.com/coins/images/69318/large/river-token.png"],
  RUNE: ["THORChain", "https://coin-images.coingecko.com/coins/images/6595/large/THORChain_RUNE_Token.png"],
  S: ["Sonic", "https://coin-images.coingecko.com/coins/images/38108/large/200x200_Sonic_Logo.png"],
  SAND: ["The Sandbox", "https://coin-images.coingecko.com/coins/images/12129/large/sandbox_logo.jpg"],
  SEI: ["Sei", "https://coin-images.coingecko.com/coins/images/28205/large/SEI_2x.png"],
  SKY: ["Sky", "https://coin-images.coingecko.com/coins/images/39925/large/sky.jpg"],
  SNX: ["Synthetix", "https://coin-images.coingecko.com/coins/images/3406/large/SNX.png"],
  SPX: ["SPX6900", "https://coin-images.coingecko.com/coins/images/31401/large/centeredcoin_%281%29.png"],
  STX: ["Stacks", "https://coin-images.coingecko.com/coins/images/2069/large/Stacks_Logo_png.png"],
  SUPER: ["SuperVerse", "https://coin-images.coingecko.com/coins/images/14040/large/SV-Logo-200x200.png"],
  SUSHI: ["Sushi", "https://coin-images.coingecko.com/coins/images/12271/large/512x512_Logo_no_chop.png"],
  SYRUP: ["Maple Finance", "https://coin-images.coingecko.com/coins/images/51232/large/_SYRUP.png"],
  TRB: ["Tellor Tributes", "https://coin-images.coingecko.com/coins/images/9644/large/TRB-New_Logo.png"],
  USUAL: ["Usual", "https://coin-images.coingecko.com/coins/images/51091/large/USUAL.jpg"],
  ZORA: ["Zora", "https://coin-images.coingecko.com/coins/images/54693/large/zora.jpg"],
  LUNC: ["Terra Luna Classic", "https://coin-images.coingecko.com/coins/images/8284/large/01_LunaClassic_color.png"],
  ZEN: ["Horizen", "https://coin-images.coingecko.com/coins/images/691/large/Horizen2.0-logo_icon-on-yellow_%281%29.png"],
  EVAA: ["EVAA Protocol", "https://coin-images.coingecko.com/coins/images/69601/large/evaa.png"],
  ACE: ["Fusionist", "https://coin-images.coingecko.com/coins/images/33528/large/ACE.png"],
  DYM: ["Dymension", "https://coin-images.coingecko.com/coins/images/34182/large/dym.png"],
  STBL: ["STBL", "https://coin-images.coingecko.com/coins/images/69277/large/stbl.png"],
  SAGA: ["Saga", "https://coin-images.coingecko.com/coins/images/25691/large/zcPXETKs_400x400.jpg"],
  AI: ["Sleepless AI", "https://coin-images.coingecko.com/coins/images/34011/large/z5d4nRDO_400x400.jpg"],
  STABLE: ["Stable", "https://coin-images.coingecko.com/coins/images/69242/large/stable-logotype-framed-square-light.png"],
  ROBO: ["Fabric Protocol", "https://coin-images.coingecko.com/coins/images/102172005/large/fab.png"],
  VAR: ["Variational", "https://coin-images.coingecko.com/coins/images/102174412/large/Logo_Black.png"],
  XTEN: ["Extended", "https://coin-images.coingecko.com/coins/images/102179927/large/extended.png"],
  PEARL: ["Pearl", "https://coin-images.coingecko.com/coins/images/102173580/large/pearl.png"],
  MORPHO: ["Morpho", "https://coin-images.coingecko.com/coins/images/29837/large/Morpho-token-icon.png"],
  XPL: ["Plasma", "https://coin-images.coingecko.com/coins/images/66489/large/Plasma-symbol-green-1.png"],
  LIT: ["Lighter", "https://coin-images.coingecko.com/coins/images/71121/large/lighter.png"],
  MON: ["Monad", "https://coin-images.coingecko.com/coins/images/38927/large/mon.png"],
  VVV: ["Venice Token", "https://coin-images.coingecko.com/coins/images/54023/large/VVV_Token_Transparent.png"],
  CTR: ["Citrea", "https://coin-images.coingecko.com/coins/images/102173169/large/CTR.png"],
  YGG: ["Yield Guild Games", perpSvg("ygg")],
  NEO: ["Neo", "https://coin-images.coingecko.com/coins/images/480/large/NEO_512_512.png"],
  NXPC: ["NEXPACE", "https://coin-images.coingecko.com/coins/images/55703/large/wk63iOZz_400x400.png"],
  BRETT: ["Brett", perpSvg("brett")],
};

const CURATED_EXTRA_ASSETS: readonly PerpAssetEntry[] = [
  // Core Solana Spot-linked crypto perps with explicit mints
  { symbol: "SOL", name: "Solana", category: "crypto", logoUrl: null, emblem: null, spotMint: "So11111111111111111111111111111111111111112" },
  { symbol: "METADAO", name: "MetaDAO", category: "crypto", logoUrl: null, emblem: null, spotMint: "METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta" },
  { symbol: "MEGA", name: "MegaETH", category: "crypto", logoUrl: null, emblem: null },
  { symbol: "2Z", name: "DoubleZero", category: "crypto", logoUrl: null, emblem: null },
  { symbol: "CHIP", name: "USD.AI", category: "crypto", logoUrl: null, emblem: null },
  { symbol: "BP", name: "Backpack", category: "crypto", logoUrl: null, emblem: null },
  { symbol: "SKR", name: "Seeker", category: "crypto", logoUrl: null, emblem: null },
  // FX pairs with stacked base + quote country flags
  { symbol: "EURUSD", name: "Euro / US Dollar", category: "fx", logoUrl: null, emblem: { glyph: "€", kind: "fx", flag: "eu", quoteFlag: "us" } },
  { symbol: "GBPUSD", name: "British Pound / USD", category: "fx", logoUrl: null, emblem: { glyph: "£", kind: "fx", flag: "gb", quoteFlag: "us" } },
  { symbol: "USDJPY", name: "US Dollar / Yen", category: "fx", logoUrl: null, emblem: { glyph: "¥", kind: "fx", flag: "us", quoteFlag: "jp" } },
  { symbol: "USDCHF", name: "US Dollar / Swiss Franc", category: "fx", logoUrl: null, emblem: { glyph: "Fr", kind: "fx", flag: "us", quoteFlag: "ch" } },
  { symbol: "AUDUSD", name: "Australian Dollar / USD", category: "fx", logoUrl: null, emblem: { glyph: "A$", kind: "fx", flag: "au", quoteFlag: "us" } },
  { symbol: "USDCAD", name: "US Dollar / Canadian Dollar", category: "fx", logoUrl: null, emblem: { glyph: "C$", kind: "fx", flag: "us", quoteFlag: "ca" } },
  { symbol: "USDMXN", name: "US Dollar / Mexican Peso", category: "fx", logoUrl: null, emblem: { glyph: "M$", kind: "fx", flag: "us", quoteFlag: "mx" } },
  { symbol: "NZDUSD", name: "New Zealand Dollar / USD", category: "fx", logoUrl: null, emblem: { glyph: "NZ", kind: "fx", flag: "nz", quoteFlag: "us" } },
  { symbol: "USDKRW", name: "US Dollar / Korean Won", category: "fx", logoUrl: null, emblem: { glyph: "₩", kind: "fx", flag: "us", quoteFlag: "kr" } },
  // Commodities (self-hosted crisp vector SVGs on tokens.pennysia.com/perps/)
  { symbol: "XAU", name: "Gold (1 oz)", category: "commodities", logoUrl: perpSvg("xau"), emblem: { glyph: "Au", kind: "gold" } },
  { symbol: "XAG", name: "Silver (1 oz)", category: "commodities", logoUrl: perpSvg("xag"), emblem: { glyph: "Ag", kind: "silver" } },
  { symbol: "PAXG", name: "PAX Gold", category: "commodities", logoUrl: "https://coin-images.coingecko.com/coins/images/9519/large/asset-paxg.png", emblem: null },
  { symbol: "COPPER", name: "Copper", category: "commodities", logoUrl: perpSvg("copper"), emblem: { glyph: "Cu", kind: "copper" } },
  { symbol: "PLATINUM", name: "Platinum (1 oz)", category: "commodities", logoUrl: perpSvg("platinum"), emblem: { glyph: "Pt", kind: "platinum" } },
  { symbol: "XPD", name: "Palladium (1 oz)", category: "commodities", logoUrl: perpSvg("xpd"), emblem: { glyph: "Pd", kind: "platinum" } },
  { symbol: "WTI", name: "WTI Crude Oil", category: "commodities", logoUrl: perpSvg("wti"), emblem: { glyph: "OIL", kind: "oil" } },
  { symbol: "BRENT", name: "Brent Crude Oil", category: "commodities", logoUrl: perpSvg("brent"), emblem: { glyph: "OIL", kind: "oil" } },
  { symbol: "HO", name: "Heating Oil", category: "commodities", logoUrl: perpSvg("ho"), emblem: { glyph: "HO", kind: "oil" } },
  { symbol: "NATGAS", name: "Natural Gas", category: "commodities", logoUrl: perpSvg("natgas"), emblem: { glyph: "GAS", kind: "gas" } },
  { symbol: "URNM", name: "Sprott Uranium Miners ETF", category: "commodities", logoUrl: null, emblem: { glyph: "U", kind: "index" } },
  // Global Indices & Macro ETFs
  { symbol: "US500", name: "S&P 500 Index", category: "indices", logoUrl: perpSvg("us500"), emblem: { glyph: "500", kind: "index", flag: "us" } },
  { symbol: "US100", name: "Nasdaq 100 Index", category: "indices", logoUrl: perpSvg("us100"), emblem: { glyph: "100", kind: "index", flag: "us" } },
  { symbol: "US10Y", name: "US 10Y Treasury Note", category: "indices", logoUrl: perpSvg("us10y"), emblem: { glyph: "10Y", kind: "index", flag: "us" } },
  { symbol: "JP225", name: "Nikkei 225 Index", category: "indices", logoUrl: perpSvg("jp225"), emblem: { glyph: "225", kind: "index", flag: "jp" } },
  { symbol: "KR200", name: "KOSPI 200 Index", category: "indices", logoUrl: perpSvg("kr200"), emblem: { glyph: "200", kind: "index", flag: "kr" } },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", category: "indices", logoUrl: null, emblem: { glyph: "SPY", kind: "index", flag: "us" } },
  { symbol: "QQQ", name: "Invesco QQQ ETF", category: "indices", logoUrl: null, emblem: { glyph: "QQQ", kind: "index", flag: "us" } },
  { symbol: "SMH", name: "VanEck Semiconductor ETF", category: "indices", logoUrl: perpSvg("smh"), emblem: { glyph: "SMH", kind: "index" } },
  { symbol: "XBI", name: "SPDR S&P Biotech ETF", category: "indices", logoUrl: perpSvg("xbi"), emblem: { glyph: "XBI", kind: "index" } },
  { symbol: "SOXL", name: "Semiconductor Bull 3× ETF", category: "indices", logoUrl: null, emblem: { glyph: "3×", kind: "index" } },
  { symbol: "SOXS", name: "Semiconductor Bear 3× ETF", category: "indices", logoUrl: perpSvg("soxs"), emblem: { glyph: "-3×", kind: "index" } },
  { symbol: "KRE", name: "SPDR Regional Banking ETF", category: "indices", logoUrl: perpSvg("kre"), emblem: { glyph: "KRE", kind: "index" } },
  { symbol: "KORU", name: "MSCI South Korea Bull 3×", category: "indices", logoUrl: perpSvg("koru"), emblem: { glyph: "KR", kind: "index", flag: "kr" } },
  { symbol: "KSTR", name: "STAR 50 China Tech ETF", category: "indices", logoUrl: perpSvg("kstr"), emblem: { glyph: "KST", kind: "index" } },
  { symbol: "EWY", name: "iShares MSCI South Korea ETF", category: "indices", logoUrl: null, emblem: { glyph: "EWY", kind: "index", flag: "kr" } },
  { symbol: "EWJ", name: "iShares MSCI Japan ETF", category: "indices", logoUrl: null, emblem: { glyph: "EWJ", kind: "index", flag: "jp" } },
  { symbol: "EWZ", name: "iShares MSCI Brazil ETF", category: "indices", logoUrl: null, emblem: { glyph: "EWZ", kind: "index" } },
  { symbol: "EWT", name: "iShares MSCI Taiwan ETF", category: "indices", logoUrl: null, emblem: { glyph: "EWT", kind: "index" } },
  { symbol: "XLE", name: "Energy Select Sector SPDR", category: "indices", logoUrl: null, emblem: { glyph: "XLE", kind: "index" } },
  { symbol: "IWM", name: "iShares Russell 2000 ETF", category: "indices", logoUrl: null, emblem: { glyph: "IWM", kind: "index" } },
  { symbol: "TQQQ", name: "ProShares UltraPro QQQ 3×", category: "indices", logoUrl: null, emblem: { glyph: "3×Q", kind: "index" } },
  { symbol: "TLT", name: "20+ Year Treasury Bond ETF", category: "indices", logoUrl: null, emblem: { glyph: "20Y", kind: "index" } },
  { symbol: "DRAM", name: "Roundhill Memory ETF", category: "indices", logoUrl: perpSvg("dram"), emblem: { glyph: "DRM", kind: "index" } },
  // Stocks & Pre-IPO Equities
  { symbol: "NVDA", name: "NVIDIA", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "TSLA", name: "Tesla", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "AAPL", name: "Apple", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MSFT", name: "Microsoft", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "GOOGL", name: "Alphabet", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "AMZN", name: "Amazon", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "META", name: "Meta Platforms", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "COIN", name: "Coinbase", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MSTR", name: "MicroStrategy", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "CRCL", name: "Circle", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "PLTR", name: "Palantir", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "HOOD", name: "Robinhood", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "AMD", name: "AMD", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "INTC", name: "Intel", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MU", name: "Micron", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "AVGO", name: "Broadcom", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "ORCL", name: "Oracle", category: "stocks", logoUrl: perpSvg("orcl"), emblem: null },
  { symbol: "IBM", name: "IBM", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "CSCO", name: "Cisco", category: "stocks", logoUrl: perpSvg("csco"), emblem: null },
  { symbol: "TXN", name: "Texas Instruments", category: "stocks", logoUrl: perpSvg("txn"), emblem: null },
  { symbol: "QCOM", name: "Qualcomm", category: "stocks", logoUrl: perpSvg("qcom"), emblem: null },
  { symbol: "ARM", name: "Arm Holdings", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "AMAT", name: "Applied Materials", category: "stocks", logoUrl: perpSvg("amat"), emblem: null },
  { symbol: "KLAC", name: "KLA Corporation", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MRVL", name: "Marvell Technology", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "ASML", name: "ASML", category: "stocks", logoUrl: perpSvg("asml"), emblem: null },
  { symbol: "TSM", name: "TSMC", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "NFLX", name: "Netflix", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "SNOW", name: "Snowflake", category: "stocks", logoUrl: perpSvg("snow"), emblem: null },
  { symbol: "CRM", name: "Salesforce", category: "stocks", logoUrl: perpSvg("crm"), emblem: null },
  { symbol: "PANW", name: "Palo Alto Networks", category: "stocks", logoUrl: perpSvg("panw"), emblem: null },
  { symbol: "CRWD", name: "CrowdStrike", category: "stocks", logoUrl: perpSvg("crwd"), emblem: null },
  { symbol: "NET", name: "Cloudflare", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "DELL", name: "Dell Technologies", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "CRWV", name: "CoreWeave", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "NBIS", name: "Nebius Group", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "IREN", name: "IREN", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "CRDO", name: "Credo Technology", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "LLY", name: "Eli Lilly", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MRNA", name: "Moderna", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "JPM", name: "JPMorgan Chase", category: "stocks", logoUrl: perpSvg("jpm"), emblem: null },
  { symbol: "BAC", name: "Bank of America", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "BABA", name: "Alibaba", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "SNDK", name: "SanDisk", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "ANT", name: "Anthropic", category: "stocks", logoUrl: perpSvg("ant"), emblem: null },
  { symbol: "CBRS", name: "Cerebras Systems", category: "stocks", logoUrl: perpSvg("cbrs"), emblem: null },
  { symbol: "SKHY", name: "SK Hynix (DR)", category: "stocks", logoUrl: perpSvg("skhynix"), emblem: null },
  { symbol: "SPCX", name: "SpaceX", category: "stocks", logoUrl: perpSvg("spcx"), emblem: { glyph: "SX", kind: "equity" } },
  { symbol: "OPENAI", name: "OpenAI", category: "stocks", logoUrl: perpSvg("openai"), emblem: { glyph: "OAI", kind: "equity" } },
  { symbol: "SKHYNIX", name: "SK Hynix", category: "stocks", logoUrl: perpSvg("skhynix"), emblem: { glyph: "SK", kind: "equity" } },
  { symbol: "SAMSUNG", name: "Samsung Electronics", category: "stocks", logoUrl: perpSvg("samsung"), emblem: { glyph: "SS", kind: "equity" } },
  { symbol: "HYUNDAI", name: "Hyundai Motor", category: "stocks", logoUrl: perpSvg("hyundai"), emblem: { glyph: "HY", kind: "equity" } },
  { symbol: "SOFTBANK", name: "SoftBank Group", category: "stocks", logoUrl: perpSvg("softbank"), emblem: { glyph: "SB", kind: "equity" } },
  { symbol: "TENCENT", name: "Tencent Holdings", category: "stocks", logoUrl: perpSvg("tencent"), emblem: { glyph: "TC", kind: "equity" } },
  { symbol: "XIAOMI", name: "Xiaomi", category: "stocks", logoUrl: perpSvg("xiaomi"), emblem: { glyph: "MI", kind: "equity" } },
  { symbol: "SMIC", name: "SMIC", category: "stocks", logoUrl: perpSvg("smic"), emblem: { glyph: "SM", kind: "equity" } },
  { symbol: "KIOXIA", name: "Kioxia Holdings", category: "stocks", logoUrl: perpSvg("kioxia"), emblem: { glyph: "KX", kind: "equity" } },
  { symbol: "SHEIN", name: "Shein", category: "stocks", logoUrl: perpSvg("shein"), emblem: { glyph: "SH", kind: "equity" } },
  { symbol: "MINIMAX", name: "MiniMax", category: "stocks", logoUrl: perpSvg("minimax"), emblem: { glyph: "MM", kind: "equity" } },
  { symbol: "ZHIPU", name: "Zhipu AI", category: "stocks", logoUrl: perpSvg("zhipu"), emblem: { glyph: "ZP", kind: "equity" } },
  { symbol: "CXMT", name: "ChangXin Memory (CXMT)", category: "stocks", logoUrl: perpSvg("cxmt"), emblem: { glyph: "CX", kind: "equity" } },
  { symbol: "UNITREE", name: "Unitree Robotics", category: "stocks", logoUrl: perpSvg("unitree"), emblem: { glyph: "UT", kind: "equity" } },
  { symbol: "H100", name: "NVIDIA H100 GPU Index", category: "stocks", logoUrl: perpSvg("h100"), emblem: { glyph: "GPU", kind: "equity" } },
  { symbol: "BX", name: "Blackstone", category: "stocks", logoUrl: perpSvg("bx"), emblem: { glyph: "BX", kind: "equity" } },
  { symbol: "ZM", name: "Zoom", category: "stocks", logoUrl: perpSvg("zm"), emblem: { glyph: "ZM", kind: "equity" } },
  { symbol: "NOW", name: "ServiceNow", category: "stocks", logoUrl: perpSvg("now"), emblem: { glyph: "NOW", kind: "equity" } },
  { symbol: "AAOI", name: "Applied Optoelectronics", category: "stocks", logoUrl: perpSvg("aaoi"), emblem: { glyph: "AA", kind: "equity" } },
  { symbol: "PFG", name: "Principal Financial", category: "stocks", logoUrl: perpSvg("pfg"), emblem: { glyph: "PFG", kind: "equity" } },
  { symbol: "BMNR", name: "BitMine Immersion", category: "stocks", logoUrl: null, emblem: { glyph: "BM", kind: "equity" } },
  { symbol: "LAC", name: "Lithium Americas", category: "stocks", logoUrl: perpSvg("lac"), emblem: { glyph: "LA", kind: "equity" } },
  { symbol: "GEV", name: "GE Vernova", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "RKLB", name: "Rocket Lab", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "COST", name: "Costco", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "RIVN", name: "Rivian", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "HIMS", name: "Hims & Hers Health", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "DKNG", name: "DraftKings", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "RDDT", name: "Reddit", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "GME", name: "GameStop", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "LRCX", name: "Lam Research", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "LITE", name: "Lumentum Holdings", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "TTWO", name: "Take-Two Interactive", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "TWST", name: "Twist Bioscience", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "USAR", name: "USA Rare Earth", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "STRC", name: "Strategy Preferred (STRC)", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "BE", name: "Bloom Energy", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "BB", name: "BlackBerry", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "WEN", name: "Wendy's", category: "stocks", logoUrl: null, emblem: null },
  { symbol: "MUU", name: "Micron 2× Long ETF", category: "indices", logoUrl: perpSvg("muu"), emblem: { glyph: "2×MU", kind: "index" } },
  { symbol: "NCLD", name: "Roundhill Neocloud ETF", category: "indices", logoUrl: perpSvg("ncld"), emblem: { glyph: "NCLD", kind: "index" } },
  { symbol: "SNXX", name: "SanDisk 2× Long ETF", category: "indices", logoUrl: null, emblem: null },
  { symbol: "SHAZ", name: "SharonAI", category: "stocks", logoUrl: "https://coin-images.coingecko.com/coins/images/102176345/large/SHAZx.png", emblem: { glyph: "SH", kind: "equity" } },
  { symbol: "STABLECOINX", name: "StablecoinX", category: "stocks", logoUrl: "https://coin-images.coingecko.com/coins/images/102179262/large/USDEc-icon-200.png", emblem: { glyph: "SX", kind: "equity" } },
  { symbol: "GIGADEV", name: "GigaDevice Semiconductor", category: "stocks", logoUrl: "https://coin-images.coingecko.com/coins/images/102180722/large/gigadev.png", emblem: { glyph: "GD", kind: "equity" } },
  { symbol: "PURRDAT", name: "Hyperliquid Strategies", category: "stocks", logoUrl: `${SELF_PERP_ICON_BASE}/purrdat.webp`, emblem: { glyph: "PR", kind: "equity" } },
];

/**
 * Price-verified canonical Solana Spot mints for Spot-backed perpetual markets.
 * Used to unify `/markets/<SPOT_SYMBOL>` and `/markets/<SPOT_SYMBOL>?mode=perps` into one page.
 */
const PERP_SPOT_MINTS: Readonly<Record<string, readonly [string, string, PerpAssetCategory]>> = {
  "2Z": ["J6pQQ3FAcJQeWPPGppWRb4nM8jU3wLyYbRrLh7feMfvd", "DoubleZero", "crypto"],
  AAPL: ["XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", "Apple", "stocks"],
  AAVE: ["AavE1kKKnesPw4MuRJmJ9jZs9QzEE8CPxQ3ViczUDfc1", "Aave", "crypto"],
  AMD: ["AMD8XwJXgQ9WV45Wyj9yFLejxzf2J6VM1PJY8bJEjeES", "AMD", "stocks"],
  AMZN: ["Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg", "Amazon", "stocks"],
  ANSEM: ["9cRCn9rGT8V2imeM2BaKs13yhMEais3ruM3rPvTGpump", "The Black Bull", "crypto"],
  ANT: ["XsYzw7XHj8K2WHeoeNQVyevMmzjzXfcJ8tQ4FmdN1DL", "Anthropic", "stocks"],
  APE: ["C1MHyoTJpRTeS9AQCyspNVu2EWAYCZwmJ1jNkEArFP1f", "ApeCoin", "crypto"],
  ARB: ["ARBzQTYDCW2KnVEjs1Mc81LekB1ibVFZKbSVmorkoT9d", "Arbitrum", "crypto"],
  ARC: ["61V8vBaqAGMpgDQi4JcAwo1dmBGHsyhzodcPqnEVpump", "AI Rig Complex", "crypto"],
  ARM: ["ARMbSB1MBRQrY6PNMao1HdQ431VafC6JRJCsGZ2Yv3iJ", "Arm Holdings", "stocks"],
  ASTER: ["ASTERYpc2EhivYWSbtuWPuCMdXtZGmHwtH93NqYVw45Z", "Aster", "crypto"],
  AVAX: ["avaxGHCq3T7hoxd73oY2KY9hJSTaeMibXvHy5KNzh5D", "Avalanche", "crypto"],
  AVGO: ["XsgSaSvNSqLTtFuyWPBhK9196Xb9Bbdyjj4fH3cPJGo", "Broadcom", "stocks"],
  BABA: ["BABANGA4JE7Kkam4nTrALAwAVgsNJUuFJnnkF7S16BZp", "Alibaba", "stocks"],
  BB: ["BBosJLw8ZzoATiEyywiifx7AgmrD2Cm3XjFWbhbRhChy", "BlackBerry", "stocks"],
  BE: ["BEBVfXZ8uCxRBuunEbW9wcq9r7W9ySNo14oJBJkDgpZx", "Bloom Energy", "stocks"],
  BIO: ["bioJ9JTqW62MLz7UKHU69gtKhPpGi1BQhccj2kmSvUJ", "BIO", "crypto"],
  BMNR: ["MYXqkDYbzr7vjXAz2BapR4AiYRXzoikGirrLoRzondo", "BitMine Immersion", "stocks"],
  BOME: ["ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82", "BOOK OF MEME", "crypto"],
  BONK: ["DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "Bonk", "crypto"],
  BOT: ["BoTx8y9ynfdxf5ZjWtCoBVkff52qKA82ysaLU8ZM6d8T", "RoboStrategy", "stocks"],
  BP: ["BPxxfRCXkUVhig4HS1Lh7kZqV6SPJhzfEk4x6fVBjPCy", "Backpack", "crypto"],
  BTC: ["cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", "Bitcoin", "crypto"],
  CAKE: ["4qQeZ5LwSz6HuupUu8jCtgXyW1mYQcNbFAW1sWZp89HL", "PancakeSwap", "crypto"],
  CBRS: ["CBRSFBbQPpp77NpMcwbTN6fhBHmZM94oFLJvruytw4Fi", "Cerebras Systems", "stocks"],
  CC: ["9fQdbtgJDvBXAX9QefbsSXBiEzMsv79ve4Lj7cbJeh2M", "Canton Coin", "crypto"],
  CHIP: ["chipCAT7vi5CZtbZsn9z7iMPXvFwyAnKz3QFu8XVuHm", "USD.AI", "crypto"],
  COIN: ["Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu", "Coinbase", "stocks"],
  COST: ["CZEB3WNZuF2Yz1z2H81RcCk8T7fsw82KB33zqamASVsg", "Costco", "stocks"],
  CRCL: ["XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", "Circle", "stocks"],
  CRWV: ["CRWVJeR2yEZuDUKYfGuKCHvLz8ywn4LGvovHfy5WiFmi", "CoreWeave", "stocks"],
  DELL: ["DELL2aRKQz7DMq5DrKLtkn47ZCnbxXPZXrSGbkmd13wy", "Dell Technologies", "stocks"],
  DKNG: ["DKNGQFNGQmoBdXSRGKJ8tTu7uPDasw5JDcfMmWniNfow", "DraftKings", "stocks"],
  DOGE: ["DoGEV7LASBkQbibMc5k5vKnTZoMg423GpJ5QtJEGfm7R", "Dogecoin", "crypto"],
  DRAM: ["DRAMjSWR7HRfJKjRkvQWYL2bcaejaVhuxEcjf4pAY4Cw", "Roundhill Memory ETF", "indices"],
  ENA: ["72QvBVwpxqmheEPfaCwWSWqEFsUy3rhWt6JhQBMNTwD1", "Ethena", "crypto"],
  ETH: ["7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", "Ethereum", "crypto"],
  EWY: ["EWY4owSJYMpwN33qGDu5gGxpkQkpMJu8ZUsQJaNZG5dv", "iShares MSCI South Korea ETF", "indices"],
  FARTCOIN: ["9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", "Fartcoin", "crypto"],
  GME: ["Xsf9mBktVB9BSU5kf4nHxPq5hCBJ2j2ui3ecFGxPRGc", "GameStop", "stocks"],
  GOOGL: ["XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", "Alphabet", "stocks"],
  GRASS: ["Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs", "Grass", "crypto"],
  GRIFFAIN: ["KENJSUYLASHUMfHyy5o4Hp2FdNqZg1AsUPhfH2kYvEP", "Griffain", "crypto"],
  HIMS: ["HiMSSzzwkZkrXJ4PGVJRdtfLaANeAztjjcgk5Dxe7Lwx", "Hims & Hers Health", "stocks"],
  HOOD: ["XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg", "Robinhood", "stocks"],
  HYPE: ["98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g", "Hyperliquid", "crypto"],
  IBM: ["BMKdM4yUxX12moFqVk195k7coMbaybd4RUKCUdm7D1Sk", "IBM", "stocks"],
  INJ: ["1NJMqVM4PadjuzYmeB7zV7q7DV8oB3ExaQCd9x6KsLz", "Injective", "crypto"],
  INTC: ["XshPgPdXFRWB8tP1j82rebb2Q9rPgGX37RuqzohmArM", "Intel", "stocks"],
  IREN: ["RENzhrJQgmAnfcLhU1U5XwAMc6TC15UA6jCbPBaasnj", "IREN", "stocks"],
  JTO: ["jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", "Jito", "crypto"],
  JUP: ["JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "Jupiter", "crypto"],
  LINK: ["LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L", "Chainlink", "crypto"],
  LIT: ["EicWvteVi2fWepEzS3FYWsnuPoP6caZfjnKqNvydLjCH", "Lighter", "crypto"],
  LLY: ["LLYuwZ33keFihgwoxXsBawy31AiRFLFSva32TYq5TvD", "Eli Lilly", "stocks"],
  ME: ["MEFNBXixkEbait3xn9bkm8WsJzXtVsaJEn4c8Sam21u", "Magic Eden", "crypto"],
  MEGA: ["megaA5QDK1qLXtjpvg9oCFMvxT9d5BCMrVTBddnM5kV", "MegaETH", "crypto"],
  MELANIA: ["FUAfBo2jgks6gB4Z4LfZkqSZgzNucisEHqnNebaRxM1P", "Melania Meme", "crypto"],
  MET: ["METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL", "Meteora", "crypto"],
  META: ["Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu", "Meta Platforms", "stocks"],
  METADAO: ["METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta", "MetaDAO", "crypto"],
  MNT: ["4SoQ8UkWfeDH47T56PA53CZCeW4KytYCiU65CwBWoJUt", "Mantle", "crypto"],
  MON: ["CrAr4RRJMBVwRsZtT62pEhfA9H5utymC2mVx8e7FreP2", "Monad", "crypto"],
  MOODENG: ["ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY", "Moo Deng", "crypto"],
  MORPHO: ["Morpho2VPeTr2E1Jx6monxCzF7mqwUnjz74RdwLXYyP", "Morpho", "crypto"],
  MRNA: ["MRNAzXzhNcaEXJPibHEn8cd4vyekCDiivTyEwswLUCT", "Moderna", "stocks"],
  MRVL: ["MRVLSjkR2ceUBukujaD3xCyHP1H3B2SzpsNTZF546jo", "Marvell Technology", "stocks"],
  MSFT: ["XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX", "Microsoft", "stocks"],
  MSTR: ["XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ", "MicroStrategy", "stocks"],
  MU: ["MUxEsUKSMACyw5fZf68wxf5FLnZVhtU9CwH8uNNGay1", "Micron", "stocks"],
  NBIS: ["NBiSF3UaVUFtRzHwAfxyHsBCAZWGEKnMpewAE4oh7BG", "Nebius Group", "stocks"],
  NEAR: ["3ZLekZYq2qkZiSpnSvabjit34tUkjSwD1JFuW9as9wBG", "NEAR Protocol", "crypto"],
  NET: ["NETqruv6aqCknkyHpuMCBiBM3kxkhTEMPqhqNNUWFUe", "Cloudflare", "stocks"],
  NVDA: ["Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", "NVIDIA", "stocks"],
  ONDO: ["ondohH8Vssxiqcy5u6Efi4AYN17KZrzQtv2a91dnrgW", "Ondo", "crypto"],
  ORCA: ["orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", "Orca", "crypto"],
  ORCL: ["GmDADFpfwjfzZq9MfCafMDTS69MgVjtzD7Fd9a4ondo", "Oracle", "stocks"],
  ORE: ["oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp", "ORE", "crypto"],
  PENGU: ["2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", "Pudgy Penguins", "crypto"],
  PEPE: ["PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m", "Pepe", "crypto"],
  PIPPIN: ["Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump", "Pippin", "crypto"],
  PLTR: ["XsoBhf2ufR8fTyNSjqfU71DYGaE6Z3SUGAidpzriAA4", "Palantir", "stocks"],
  PONS: ["poNSfquKq512ApeYjVghwViSun4x1MhCqHVH2Paq4jN", "Pons", "crypto"],
  POPCAT: ["7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", "Popcat", "crypto"],
  PUMP: ["pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", "Pump.fun", "crypto"],
  PYTH: ["HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", "Pyth Network", "crypto"],
  QNT: ["qntUzPUsJ51abNP7VYNxkmsQ4RnvEZAhavUxsCxpxH4", "Quant", "crypto"],
  QQQ: ["Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ", "Invesco QQQ ETF", "indices"],
  RAY: ["4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", "Raydium", "crypto"],
  RDDT: ["RDDTGbhHwVXfyCvQMXzzowKjf5qrYBZAnehoXW83ooh", "Reddit", "stocks"],
  RENDER: ["rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", "Render", "crypto"],
  RIVN: ["RcZmt84VMJv9bDhKqmw1uWDahYrUT468VwAChTnfD8p", "Rivian", "stocks"],
  RKLB: ["RKLBnAXGqv31iZomqsuAWkQm1aqC7JwwvbCfzGdqAhz", "Rocket Lab", "stocks"],
  S: ["3rQK45d1ojXR7vtvCmeNjKKVycnVWqaVcP3zk1G39RJR", "Sonic", "crypto"],
  SHIB: ["shib5gSoVKPjwkXrxRk7SbQFzb2R9rQB3TgQWYX4RwW", "Shiba Inu", "crypto"],
  SKHY: ["SKHYhSjuRWHgikq8eRKbtBbpABgJSkd7ytQV14i9EQ3", "SK Hynix (DR)", "stocks"],
  SKR: ["SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3", "Seeker", "crypto"],
  SNDK: ["SNDKbwMUQvZhnLnxLduradgLHG5KrPuKwpnrkkGRhfH", "SanDisk", "stocks"],
  SOL: ["So11111111111111111111111111111111111111112", "Solana", "crypto"],
  SPCX: ["Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8", "SpaceX", "stocks"],
  SPX: ["J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr", "SPX6900", "crypto"],
  SPY: ["XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", "SPDR S&P 500 ETF", "indices"],
  STONK: ["6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx", "STONK", "crypto"],
  STRC: ["Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH", "Strategy Preferred (STRC)", "stocks"],
  STRK: ["HsRpHQn6VbyMs5b5j5SV6xQ2VvpvvCCzu19GjytVSCoz", "Starknet", "crypto"],
  SUI: ["suifhC9gU1VbJAPYPTBkHJyyyStKGLLYPVDTmPoqbvA", "Sui", "crypto"],
  TAO: ["taoC6xyv2v8tDLcev4uaGUgV4vdQsWJrGft2kcBRrBY", "Bittensor", "crypto"],
  TQQQ: ["XsjQP3iMAaQ3kQScQKthQpx9ALRbjKAjQtHg6TFomoc", "TQQQ", "indices"],
  TRUMP: ["6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", "Official Trump", "crypto"],
  TRX: ["GbbesPbaYh5uiAZSYNXTc7w9jty1rpg3P9L4JeN4LkKc", "TRON", "crypto"],
  TSLA: ["XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", "Tesla", "stocks"],
  TSM: ["XsafvsGtzFqqHgTnA3aPC83EAMkacU5mcGtcSayhpVV", "TSMC", "stocks"],
  TTWO: ["TTWofwAge91oFhZs7kpQdyrVRkmevgM88xijGvQFbKo", "Take-Two Interactive", "stocks"],
  UNI: ["uniHfuPhEQSrtpzXpJZDCSq53yaejKKpNhFUiKoHKHV", "Uniswap", "crypto"],
  USELESS: ["Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk", "Useless Coin", "crypto"],
  VIRTUAL: ["3iQL8BFS2vE7mww4ehAqQHAsbmRNCrPxizWAT2Zfyr9y", "Virtuals Protocol", "crypto"],
  VVV: ["VVV4UdRywr7SLafPHzqXwRCw7myXkmgCtitXUvj8g8c", "Venice Token", "crypto"],
  W: ["85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ", "Wormhole", "crypto"],
  WEN: ["WENAZ2WyPbmgvUcKfQ8hyMDfBQP9bZ65hsZ5KTFrRGZ", "Wendy's", "stocks"],
  WIF: ["EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "dogwifhat", "crypto"],
  WLD: ["WLDTE73PPdfFFjhpBz8Yuhvx5N45gvgEgyMXqwa3rFn", "Worldcoin", "crypto"],
  WLFI: ["WLFinEv6ypjkczcS83FZqFpgFZYwQXutRbxGe7oC16g", "World Liberty Financial", "crypto"],
  XAU: ["AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P", "Gold (1 oz)", "commodities"],
  XMR: ["WXMRyRZhsa19ety5erZhHg4N3xj3EVN92u94422teJp", "Monero", "crypto"],
  XPL: ["XPLTrL1ZH3tZJBdFWbbtrNjK9qoqZWfuhQJnXibbdfT", "Plasma", "crypto"],
  ZEC: ["A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS", "Zcash", "crypto"],
  ZETA: ["BdpN5F9DQwm3rFbzT3xJiCLeUbjQHUphLCKEKfYPtnaK", "ZetaChain", "crypto"],
};

let cachedPayload: PennysiaPerpsAssetsPayload | null = null;

/** Builds the deterministic, immutable SSOT payload for `GET /private/v1/perps/assets`. */
export function getPerpsAssetsPayload(): PennysiaPerpsAssetsPayload {
  if (cachedPayload !== null) return cachedPayload;
  const assets: Record<string, PerpAssetEntry> = {};
  for (const [symbol, [name, logoUrl, spotMint]] of Object.entries(CRYPTO_LOGOS)) {
    const linkedMint = spotMint ?? PERP_SPOT_MINTS[symbol]?.[0];
    assets[symbol] = {
      symbol,
      name,
      category: "crypto",
      logoUrl,
      emblem: null,
      ...(linkedMint ? { spotMint: linkedMint } : {}),
    };
  }
  for (const entry of CURATED_EXTRA_ASSETS) {
    const linkedMint = entry.spotMint ?? PERP_SPOT_MINTS[entry.symbol]?.[0];
    assets[entry.symbol] = linkedMint ? { ...entry, spotMint: linkedMint } : entry;
  }
  for (const [symbol, [spotMint, name, category]] of Object.entries(PERP_SPOT_MINTS)) {
    if (assets[symbol] === undefined) {
      assets[symbol] = { symbol, name, category, logoUrl: null, emblem: null, spotMint };
    }
  }
  const count = Object.keys(assets).length;
  const aliasCount = Object.keys(PERP_ALIASES).length;
  cachedPayload = {
    schemaVersion: 1,
    version: PERPS_ASSETS_VERSION,
    etag: `"perps-assets-${PERPS_ASSETS_VERSION}-${count}-${aliasCount}"`,
    count,
    aliases: PERP_ALIASES,
    assets,
  };
  return cachedPayload;
}
