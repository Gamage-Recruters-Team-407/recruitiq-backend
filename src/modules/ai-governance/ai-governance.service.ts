// DEV-06 | ai-governance | service
import { AppError } from '../../utils/errors';
import { AIGovernanceRepository } from './ai-governance.repository';
import {
  AIFeatureKey,
  AIGovernanceTicketQuery,
  CreateAIGovernanceTicketInput,
  IAIGovernanceTicket,
  IAIModelConfig,
  UpdateAIGovernanceTicketInput,
  UpsertAIModelConfigInput,
} from './ai-governance.types';

export class AIGovernanceService {
  constructor(private readonly repository = new AIGovernanceRepository()) {}

  async listModelConfigs(): Promise<IAIModelConfig[]> {
    return this.repository.listModelConfigs();
  }

  async getModelConfig(featureKey: AIFeatureKey): Promise<IAIModelConfig> {
    const config = await this.repository.findModelConfigByFeature(featureKey);
    if (!config) {
      throw new AppError(
        `AI model config for feature "${featureKey}" not found`,
        404,
        'AI_MODEL_CONFIG_NOT_FOUND'
      );
    }
    return config;
  }

  async upsertModelConfig(
    featureKey: AIFeatureKey,
    input: UpsertAIModelConfigInput
  ): Promise<IAIModelConfig> {
    return this.repository.upsertModelConfig(featureKey, input);
  }

  async toggleKillSwitch(
    featureKey: AIFeatureKey,
    killSwitchFlag: boolean,
    updatedBy?: string
  ): Promise<IAIModelConfig> {
    const updated = await this.repository.setKillSwitch(featureKey, killSwitchFlag, updatedBy);
    if (!updated) {
      throw new AppError(
        `AI model config for feature "${featureKey}" not found`,
        404,
        'AI_MODEL_CONFIG_NOT_FOUND'
      );
    }
    return updated;
  }

  async createTicket(input: CreateAIGovernanceTicketInput): Promise<IAIGovernanceTicket> {
    return this.repository.createTicket(input);
  }

  async listTickets(query: AIGovernanceTicketQuery): Promise<IAIGovernanceTicket[]> {
    return this.repository.listTickets(query);
  }

  async getTicketById(id: string): Promise<IAIGovernanceTicket> {
    const ticket = await this.repository.findTicketById(id);
    if (!ticket) {
      throw new AppError('AI governance ticket not found', 404, 'AI_TICKET_NOT_FOUND');
    }
    return ticket;
  }

  async updateTicket(
    id: string,
    input: UpdateAIGovernanceTicketInput
  ): Promise<IAIGovernanceTicket> {
    const payload: UpdateAIGovernanceTicketInput = { ...input };
    if (input.resolutionStatus === 'RESOLVED' || input.resolutionStatus === 'DISMISSED') {
      payload.resolvedAt = new Date();
    }

    const updated = await this.repository.updateTicketById(id, payload);
    if (!updated) {
      throw new AppError('AI governance ticket not found', 404, 'AI_TICKET_NOT_FOUND');
    }
    return updated;
  }
}
