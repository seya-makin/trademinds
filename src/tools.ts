import type { Tool } from '@anthropic-ai/sdk/resources/messages/messages';
import { generateCompletion } from './claude';

export type ToolName =
  | 'analyzeMarketSentiment'
  | 'calculateRiskMetrics'
  | 'generateTradingStrategy'
  | 'analyzeTechnicalLevels';

export interface AnalyzeMarketSentimentInput {
  asset: string;
}

export type SentimentLabel = 'bullish' | 'bearish' | 'neutral';

export interface AnalyzeMarketSentimentResult {
  asset: string;
  sentiment: SentimentLabel;
  confidence: number;
  reasoning: string;
  indicators: {
    socialVolume: number;
    newsTone: number;
    institutionalFlow: string;
  };
}

export interface CalculateRiskMetricsInput {
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  accountSize: number;
}

export interface CalculateRiskMetricsResult {
  riskPercentage: number;
  rewardRiskRatio: number;
  positionSize: number;
  riskAmount: number;
  rewardAmount: number;
  assessment: 'favorable' | 'marginal' | 'unfavorable';
  summary: string;
}

export interface GenerateTradingStrategyInput {
  asset: string;
  timeframe: string;
  marketCondition: string;
}

export interface GenerateTradingStrategyResult {
  strategyName: string;
  entryConditions: string[];
  exitConditions: string[];
  riskManagementRules: string[];
  overview: string;
}

export interface AnalyzeTechnicalLevelsInput {
  asset: string;
  currentPrice: number;
}

export interface AnalyzeTechnicalLevelsResult {
  asset: string;
  currentPrice: number;
  supportLevels: number[];
  resistanceLevels: number[];
  keyPriceZones: Array<{
    label: string;
    price: number;
    significance: string;
  }>;
}

export type ToolInput =
  | AnalyzeMarketSentimentInput
  | CalculateRiskMetricsInput
  | GenerateTradingStrategyInput
  | AnalyzeTechnicalLevelsInput;

export type ToolResult =
  | AnalyzeMarketSentimentResult
  | CalculateRiskMetricsResult
  | GenerateTradingStrategyResult
  | AnalyzeTechnicalLevelsResult;

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function analyzeMarketSentiment(
  input: AnalyzeMarketSentimentInput
): AnalyzeMarketSentimentResult {
  const seed = hashString(input.asset.toUpperCase());
  const mod = seed % 100;

  let sentiment: SentimentLabel = 'neutral';
  if (mod >= 60) sentiment = 'bullish';
  else if (mod <= 35) sentiment = 'bearish';

  const confidence = 55 + (seed % 40);

  const reasoningMap: Record<SentimentLabel, string> = {
    bullish: `Aggregated signals for ${input.asset} show improving risk appetite: positive funding differentials, rising participation in derivatives, and constructive macro headlines.`,
    bearish: `Aggregated signals for ${input.asset} show defensive positioning: widening risk premia, distribution in spot volumes, and cautious institutional commentary.`,
    neutral: `Aggregated signals for ${input.asset} are mixed: range-bound price action, balanced order flow, and no dominant narrative across news or positioning data.`,
  };

  return {
    asset: input.asset,
    sentiment,
    confidence,
    reasoning: reasoningMap[sentiment],
    indicators: {
      socialVolume: 40 + (seed % 55),
      newsTone: sentiment === 'bullish' ? 0.35 : sentiment === 'bearish' ? -0.32 : 0.05,
      institutionalFlow:
        sentiment === 'bullish'
          ? 'net accumulation'
          : sentiment === 'bearish'
            ? 'net distribution'
            : 'balanced',
    },
  };
}

export function calculateRiskMetrics(
  input: CalculateRiskMetricsInput
): CalculateRiskMetricsResult {
  const { entryPrice, stopLoss, takeProfit, accountSize } = input;

  const riskPerUnit = Math.abs(entryPrice - stopLoss);
  const rewardPerUnit = Math.abs(takeProfit - entryPrice);

  const riskPercentage =
    accountSize > 0 ? (riskPerUnit / entryPrice) * 100 : 0;
  const rewardRiskRatio =
    riskPerUnit > 0 ? rewardPerUnit / riskPerUnit : 0;

  const riskBudget = accountSize * 0.01;
  const positionSize =
    riskPerUnit > 0 ? Math.floor(riskBudget / riskPerUnit) : 0;

  const riskAmount = positionSize * riskPerUnit;
  const rewardAmount = positionSize * rewardPerUnit;

  let assessment: CalculateRiskMetricsResult['assessment'] = 'marginal';
  if (rewardRiskRatio >= 2 && riskPercentage <= 2) assessment = 'favorable';
  else if (rewardRiskRatio < 1 || riskPercentage > 5) assessment = 'unfavorable';

  const summary = `Risk ${riskPercentage.toFixed(2)}% per unit move, R:R ${rewardRiskRatio.toFixed(2)}:1, suggested size ${positionSize} units ($${riskAmount.toFixed(2)} at risk, $${rewardAmount.toFixed(2)} potential reward).`;

  return {
    riskPercentage: Number(riskPercentage.toFixed(2)),
    rewardRiskRatio: Number(rewardRiskRatio.toFixed(2)),
    positionSize,
    riskAmount: Number(riskAmount.toFixed(2)),
    rewardAmount: Number(rewardAmount.toFixed(2)),
    assessment,
    summary,
  };
}

export async function generateTradingStrategy(
  input: GenerateTradingStrategyInput
): Promise<GenerateTradingStrategyResult> {
  const prompt = `Generate a concise, actionable trading strategy for:
- Asset: ${input.asset}
- Timeframe: ${input.timeframe}
- Market condition: ${input.marketCondition}

Respond in this exact JSON format only (no markdown):
{
  "strategyName": "string",
  "overview": "2-3 sentence overview",
  "entryConditions": ["condition1", "condition2", "condition3"],
  "exitConditions": ["condition1", "condition2"],
  "riskManagementRules": ["rule1", "rule2", "rule3"]
}`;

  const raw = await generateCompletion(
    [{ role: 'user', content: prompt }],
    'You are a quantitative trading strategist. Output valid JSON only.',
    1500
  );

  try {
    const cleaned = raw.replace(/```json\n?|\n?```/g, '').trim();
    const parsed = JSON.parse(cleaned) as GenerateTradingStrategyResult;
    return {
      strategyName: parsed.strategyName,
      overview: parsed.overview,
      entryConditions: parsed.entryConditions,
      exitConditions: parsed.exitConditions,
      riskManagementRules: parsed.riskManagementRules,
    };
  } catch {
    return {
      strategyName: `${input.asset} ${input.timeframe} Adaptive Plan`,
      overview: `Strategy tailored for ${input.marketCondition} conditions on ${input.timeframe}.`,
      entryConditions: [
        `Confirm ${input.marketCondition} bias on ${input.timeframe}`,
        'Wait for momentum confirmation (break of structure or VWAP reclaim)',
        'Enter on retest with reduced size',
      ],
      exitConditions: [
        'Take partial profits at 1R',
        'Trail stop below last swing low/high',
        'Exit fully if market condition thesis invalidates',
      ],
      riskManagementRules: [
        'Risk max 1% of account per trade',
        'No averaging down beyond planned scale-in',
        'Stand down after two consecutive losses',
      ],
    };
  }
}

export function analyzeTechnicalLevels(
  input: AnalyzeTechnicalLevelsInput
): AnalyzeTechnicalLevelsResult {
  const { asset, currentPrice } = input;
  const step = currentPrice * 0.012;

  const supportLevels = [
    Number((currentPrice - step * 2).toFixed(2)),
    Number((currentPrice - step * 3.5).toFixed(2)),
    Number((currentPrice - step * 5).toFixed(2)),
  ];

  const resistanceLevels = [
    Number((currentPrice + step * 2).toFixed(2)),
    Number((currentPrice + step * 3.5).toFixed(2)),
    Number((currentPrice + step * 5).toFixed(2)),
  ];

  return {
    asset,
    currentPrice,
    supportLevels,
    resistanceLevels,
    keyPriceZones: [
      {
        label: 'Demand zone',
        price: supportLevels[0] ?? currentPrice - step,
        significance: 'High — prior consolidation floor',
      },
      {
        label: 'Equilibrium',
        price: Number(currentPrice.toFixed(2)),
        significance: 'Medium — current fair value pivot',
      },
      {
        label: 'Supply zone',
        price: resistanceLevels[0] ?? currentPrice + step,
        significance: 'High — prior distribution ceiling',
      },
    ],
  };
}

export const TOOL_DEFINITIONS: Tool[] = [
  {
    name: 'analyzeMarketSentiment',
    description:
      'Analyze simulated market sentiment for an asset (bullish/bearish/neutral with confidence).',
    input_schema: {
      type: 'object',
      properties: {
        asset: { type: 'string', description: 'Asset symbol e.g. BTC, EUR/USD' },
      },
      required: ['asset'],
    },
  },
  {
    name: 'calculateRiskMetrics',
    description:
      'Calculate risk percentage, reward/risk ratio, and suggested position size.',
    input_schema: {
      type: 'object',
      properties: {
        entryPrice: { type: 'number' },
        stopLoss: { type: 'number' },
        takeProfit: { type: 'number' },
        accountSize: { type: 'number' },
      },
      required: ['entryPrice', 'stopLoss', 'takeProfit', 'accountSize'],
    },
  },
  {
    name: 'generateTradingStrategy',
    description:
      'Generate a detailed trading strategy for an asset, timeframe, and market condition.',
    input_schema: {
      type: 'object',
      properties: {
        asset: { type: 'string' },
        timeframe: { type: 'string' },
        marketCondition: { type: 'string' },
      },
      required: ['asset', 'timeframe', 'marketCondition'],
    },
  },
  {
    name: 'analyzeTechnicalLevels',
    description:
      'Identify simulated support, resistance, and key price zones for an asset.',
    input_schema: {
      type: 'object',
      properties: {
        asset: { type: 'string' },
        currentPrice: { type: 'number' },
      },
      required: ['asset', 'currentPrice'],
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function executeTool(
  name: ToolName,
  input: Record<string, unknown>
): Promise<ToolResult> {
  switch (name) {
    case 'analyzeMarketSentiment': {
      const asset = typeof input.asset === 'string' ? input.asset : 'UNKNOWN';
      return analyzeMarketSentiment({ asset });
    }
    case 'calculateRiskMetrics': {
      return calculateRiskMetrics({
        entryPrice: Number(input.entryPrice),
        stopLoss: Number(input.stopLoss),
        takeProfit: Number(input.takeProfit),
        accountSize: Number(input.accountSize),
      });
    }
    case 'generateTradingStrategy': {
      return generateTradingStrategy({
        asset: String(input.asset ?? 'UNKNOWN'),
        timeframe: String(input.timeframe ?? 'H1'),
        marketCondition: String(input.marketCondition ?? 'ranging'),
      });
    }
    case 'analyzeTechnicalLevels': {
      return analyzeTechnicalLevels({
        asset: String(input.asset ?? 'UNKNOWN'),
        currentPrice: Number(input.currentPrice ?? 0),
      });
    }
    default: {
      const _exhaustive: never = name;
      throw new Error(`Unknown tool: ${String(_exhaustive)}`);
    }
  }
}

export function summarizeToolResult(name: ToolName, result: ToolResult): string {
  if (!isRecord(result)) return 'Tool completed';

  switch (name) {
    case 'analyzeMarketSentiment':
      return `${String(result.asset)}: ${String(result.sentiment)} (${String(result.confidence)}% confidence)`;
    case 'calculateRiskMetrics':
      return String(result.summary);
    case 'generateTradingStrategy':
      return String(result.strategyName);
    case 'analyzeTechnicalLevels':
      return `${String(result.asset)} @ ${String(result.currentPrice)} — ${(result.supportLevels as number[]).length} supports, ${(result.resistanceLevels as number[]).length} resistances`;
    default:
      return 'Tool completed';
  }
}

export function isToolName(value: string): value is ToolName {
  return (
    value === 'analyzeMarketSentiment' ||
    value === 'calculateRiskMetrics' ||
    value === 'generateTradingStrategy' ||
    value === 'analyzeTechnicalLevels'
  );
}
