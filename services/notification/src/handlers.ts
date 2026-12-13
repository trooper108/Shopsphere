/**
 * EVENT -> NOTIFICATION
 *
 * This service only LISTENS. The order and payment services don't know it exists -
 * that's the beauty of events: we added notifications without touching them.
 *
 * "Email" is simulated: we log what would be sent. Swapping in a real provider
 * (SendGrid, Amazon SES, Resend) would only change `sendEmail`.
 */

import type { DomainEvent } from "@shopsphere/shared";
import { logger } from "./logger";
import { describeEvent } from "./messages";
import { addNotificationOnce, type Notification } from "./store";

function sendEmail(userId: string, notification: Notification): void {
  logger.info(
    { to: `user:${userId}`, subject: notification.title, eventId: notification.id },
    `EMAIL (simulated): ${notification.message}`,
  );
}

export async function handleEvent(event: DomainEvent): Promise<void> {
  const result = describeEvent(event);
  if (!result) return;

  const isNew = await addNotificationOnce(result.userId, result.notification);
  if (!isNew) {
    logger.info({ eventId: event.id, type: event.type }, "duplicate event ignored");
    return;
  }
  sendEmail(result.userId, result.notification);
}
