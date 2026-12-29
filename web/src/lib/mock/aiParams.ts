export interface AiParams {
  model: string;
  temperature: number;
  topP: number;
  repetitionPenalty: number;
  maxLength: number;
  ragThreshold: number;
}

export const DEFAULT_AI_PARAMS: AiParams = {
  model: "[Nom du modèle]",
  temperature: 0.4,
  topP: 0.9,
  repetitionPenalty: 1.1,
  maxLength: 1024,
  ragThreshold: 0.6,
};

let aiParamsData: AiParams = { ...DEFAULT_AI_PARAMS };

export async function getAiParams(): Promise<AiParams> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  return { ...aiParamsData };
}

export async function saveAiParams(params: AiParams): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  aiParamsData = { ...params };
}
