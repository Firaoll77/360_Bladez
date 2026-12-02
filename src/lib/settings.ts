export interface BarberPaymentMethod {
  id: string;
  label: string;
  accountNumber: string;
  accountName: string;
}

export interface ShopSettingsData {
  depositETB: number;
  telebirrNumber: string;
  telebirrName: string;
  bankName: string;
  cbeAccount: string;
  cbeName: string;
  phone: string;
  email: string;
  addressStreet: string;
  addressSuite: string;
  addressCity: string;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettingsData = {
  depositETB: 400,
  telebirrNumber: "+251 911 360 360",
  telebirrName: "360° Bladez",
  bankName: "Commercial Bank of Ethiopia (CBE)",
  cbeAccount: "1000 4829 3602",
  cbeName: "360° Bladez Barbershop",
  phone: "+251 911 360 360",
  email: "contact@360bladez.com",
  addressStreet: "Bole Road, Next to Friendship City Center",
  addressSuite: "2nd Floor, Suite 204",
  addressCity: "Addis Ababa, Ethiopia",
};

/**
 * Resolves a barber's configured payment methods from `paymentMethods` JSON,
 * falling back to legacy single-field columns or shop defaults.
 */
export function resolveBarberPaymentMethods(
  barber?: {
    name?: string | null;
    paymentMethods?: unknown;
    telebirrNumber?: string | null;
    telebirrName?: string | null;
    bankName?: string | null;
    bankAccount?: string | null;
    bankAccountName?: string | null;
  } | null,
  fallback: ShopSettingsData = DEFAULT_SHOP_SETTINGS
): BarberPaymentMethod[] {
  if (barber && Array.isArray(barber.paymentMethods)) {
    const valid = barber.paymentMethods.filter(
      (m): m is BarberPaymentMethod =>
        !!m &&
        typeof m === "object" &&
        typeof (m as BarberPaymentMethod).label === "string" &&
        typeof (m as BarberPaymentMethod).accountNumber === "string" &&
        (m as BarberPaymentMethod).label.trim().length > 0 &&
        (m as BarberPaymentMethod).accountNumber.trim().length > 0
    );
    if (valid.length > 0) return valid;
  }

  const legacy: BarberPaymentMethod[] = [];
  if (barber?.telebirrNumber?.trim()) {
    legacy.push({
      id: "telebirr",
      label: "Telebirr",
      accountNumber: barber.telebirrNumber.trim(),
      accountName: barber.telebirrName?.trim() || barber.name || fallback.telebirrName,
    });
  }
  if (barber?.bankAccount?.trim()) {
    legacy.push({
      id: "bank",
      label: barber.bankName?.trim() || fallback.bankName || "Bank Transfer",
      accountNumber: barber.bankAccount.trim(),
      accountName: barber.bankAccountName?.trim() || barber.name || fallback.cbeName,
    });
  }
  if (legacy.length > 0) return legacy;

  return [
    {
      id: "telebirr",
      label: "Telebirr",
      accountNumber: fallback.telebirrNumber,
      accountName: barber?.name || fallback.telebirrName,
    },
    {
      id: "cbe",
      label: fallback.bankName || "Bank Transfer",
      accountNumber: fallback.cbeAccount,
      accountName: barber?.name || fallback.cbeName,
    },
  ];
}
