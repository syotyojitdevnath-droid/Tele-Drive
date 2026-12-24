import { channelIdKey, getSecret, VAULT_KEY_CHANNEL_ID } from "@/lib/secure/vault";
import { useAuthStore } from "@/stores/authStore";

/** Telegram channel id of the signed-in account, or null when it is not available. */
export async function currentChannelId(): Promise<string | null> {
  try {
    const phone = useAuthStore.getState().phoneNumber;
    if (phone) return await getSecret(channelIdKey(phone));
    return await getSecret(VAULT_KEY_CHANNEL_ID);
  } catch {
    return null;
  }
}
