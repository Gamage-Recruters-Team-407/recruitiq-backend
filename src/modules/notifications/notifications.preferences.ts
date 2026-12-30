import {
  NOTIFICATION_EVENT_CATALOGUE,
  type NotificationChannel,
  type NotificationEventType,
} from './notifications.types';

export interface NotificationPreferenceResolver {
  getAllowedChannels(
    userId: string,
    eventType: NotificationEventType,
    requestedChannels: NotificationChannel[],
  ): Promise<NotificationChannel[]>;
}

/**
 * Built-in default preference resolver used until DEV-01 (`UserNotificationPref`) integrates.
 * Enforces FR-NOT-003: mandatory security/transactional/legal events can never be suppressed.
 */
const defaultPreferenceResolver: NotificationPreferenceResolver = {
  async getAllowedChannels(
    _userId: string,
    eventType: NotificationEventType,
    requestedChannels: NotificationChannel[],
  ): Promise<NotificationChannel[]> {
    const meta = NOTIFICATION_EVENT_CATALOGUE[eventType];
    if (meta.mandatory) {
      // Mandatory events ignore opt-out preferences and always dispatch on requested/default channels.
      return requestedChannels.length > 0 ? requestedChannels : meta.defaultChannels;
    }
    return requestedChannels.length > 0 ? requestedChannels : meta.defaultChannels;
  },
};

let activePreferenceResolver: NotificationPreferenceResolver = defaultPreferenceResolver;

/** Allows DEV-01 (`notification-preferences`) to plug in real user preference lookups. */
export function registerPreferenceResolver(resolver: NotificationPreferenceResolver): void {
  activePreferenceResolver = resolver;
}

export async function resolveAllowedChannels(
  userId: string,
  eventType: NotificationEventType,
  requestedChannels?: NotificationChannel[],
): Promise<NotificationChannel[]> {
  const meta = NOTIFICATION_EVENT_CATALOGUE[eventType];
  const baseChannels = requestedChannels && requestedChannels.length > 0
    ? requestedChannels
    : meta.defaultChannels;
  const resolved = await activePreferenceResolver.getAllowedChannels(userId, eventType, baseChannels);
  if (meta.mandatory && resolved.length === 0) {
    return meta.defaultChannels;
  }
  return Array.from(new Set(resolved));
}
