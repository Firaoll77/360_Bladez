"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { addDays } from "./time";
import {
  cancelBooking as cancelBookingRecord,
  createBooking,
  getAvailableSlots,
  type CreateBookingInput,
} from "./bookings";
import type { BusyInterval } from "./slots";
import { DEFAULT_SHOP_SETTINGS, type BarberPaymentMethod, type ShopSettingsData } from "./settings";
import { toUserFriendlyError } from "./errors";

export async function fetchServices() {
  return prisma.service.findMany({ where: { active: true }, orderBy: { priceETB: "asc" } });
}

export async function fetchBarbers() {
  return prisma.barber.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      specialty: true,
      bio: true,
      photoUrl: true,
      active: true,
      maxBookingsPerDay: true,
      depositETB: true,
      telebirrNumber: true,
      telebirrName: true,
      bankName: true,
      bankAccount: true,
      bankAccountName: true,
      paymentMethods: true,
    },
    orderBy: { name: "asc" },
  });
}

export async function fetchSlots(serviceId: string, barberId: string, date: string) {
  return getAvailableSlots(serviceId, barberId, date);
}

export async function fetchDayBusyAppointments(date: string): Promise<BusyInterval[]> {
  try {
    return await prisma.appointment.findMany({
      where: {
        date,
        status: { in: ["pending", "confirmed"] },
      },
      select: { barberId: true, startMin: true, endMin: true },
    });
  } catch (error) {
    console.warn("fetchDayBusyAppointments fallback to empty list:", error);
    return [];
  }
}

export async function fetchDayAppointments(barberId: string, date: string): Promise<BusyInterval[]> {
  const rows = await prisma.appointment.findMany({
    where: {
      barberId,
      date,
      status: { in: ["pending", "confirmed"] },
    },
    select: { startMin: true, endMin: true },
  });
  return rows;
}

export async function submitBooking(input: CreateBookingInput) {
  const result = await createBooking(input);
  if (result.ok) revalidatePath("/bookings");
  return result;
}

export async function cancelBookingAction(id: string, phone: string) {
  const result = await cancelBookingRecord(id, phone);
  if (result.ok) revalidatePath("/bookings");
  return result;
}

export async function lookupBookings(phone: string) {
  const normalized = phone.trim();
  if (!normalized) return [];
  return prisma.appointment.findMany({
    where: { customerPhone: normalized },
    include: { service: true, barber: true },
    orderBy: [{ date: "desc" }, { startMin: "desc" }],
    take: 50,
  });
}

export type PendingBookingData = {
  id: string;
  refCode: string;
  customerName: string;
  customerPhone: string;
  date: string;
  startMin: number;
  endMin: number;
  status: string;
  paymentMethod: string | null;
  paymentProofUrl: string | null;
  amountETB: number | null;
  notes: string | null;
  barber: {
    id: string;
    name: string;
    specialty: string;
    photoUrl: string | null;
  };
  service: {
    id: string;
    name: string;
    priceETB: number;
  };
};

export async function lookupPendingBooking(
  refCodeInput: string,
  phoneInput: string
): Promise<{ ok: true; booking: PendingBookingData } | { ok: false; error: string }> {
  const cleanRef = refCodeInput.trim().toLowerCase();
  const cleanPhone = phoneInput.trim();

  if (!cleanRef || !cleanPhone) {
    return { ok: false, error: "Please enter both your Booking Reference and Phone Number." };
  }

  const normalizeDigits = (p: string) => {
    const digits = p.replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length >= 12) {
      return "0" + digits.slice(3);
    }
    return digits;
  };

  const inputDigits = normalizeDigits(cleanPhone);

  try {
    const appointments = await prisma.appointment.findMany({
      where: {
        OR: [
          { id: { endsWith: cleanRef } },
          { id: cleanRef },
        ],
      },
      include: { service: true, barber: true },
    });

    if (appointments.length === 0) {
      return { ok: false, error: "No booking found matching that Reference Code. Please check the 8-character code on your receipt." };
    }

    // Dual verification: verify phone matches
    const matching = appointments.find((a) => {
      const storedDigits = normalizeDigits(a.customerPhone);
      return storedDigits === inputDigits || storedDigits.endsWith(inputDigits) || inputDigits.endsWith(storedDigits);
    });

    if (!matching) {
      return { ok: false, error: "That phone number does not match this booking reference. Please enter the phone number you used when booking." };
    }

    // Strictly Pending Only requirement: once status is changed from pending to other statuses, data must not be fetched
    if (matching.status !== "pending") {
      return {
        ok: false,
        error: "This booking has already been processed or confirmed by your barber and is no longer pending.",
      };
    }

    return {
      ok: true,
      booking: {
        id: matching.id,
        refCode: matching.id.slice(-8).toUpperCase(),
        customerName: matching.customerName,
        customerPhone: matching.customerPhone,
        date: matching.date,
        startMin: matching.startMin,
        endMin: matching.endMin,
        status: matching.status,
        paymentMethod: matching.paymentMethod,
        paymentProofUrl: matching.paymentProofUrl,
        amountETB: matching.amountETB,
        notes: matching.notes,
        barber: {
          id: matching.barber.id,
          name: matching.barber.name,
          specialty: matching.barber.specialty,
          photoUrl: matching.barber.photoUrl,
        },
        service: {
          id: matching.service.id,
          name: matching.service.name,
          priceETB: matching.service.priceETB,
        },
      },
    };
  } catch (err) {
    console.error("lookupPendingBooking failed:", err);
    return {
      ok: false,
      error: toUserFriendlyError(err, "Unable to look up your booking right now. Please try again in a moment."),
    };
  }
}

// ---------- Admin ----------

const ADMIN_COOKIE = "bladez_admin";
const BARBER_COOKIE = "bladez_barber";

export type ManagementSession =
  | { role: "admin" }
  | { role: "barber"; barberId: string; barberName: string }
  | null;

type RateLimitRecord = {
  attempts: number;
  lockedUntil: number;
  lastAttempt: number;
};

const loginRateLimits = new Map<string, RateLimitRecord>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export async function adminLogin(key: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || "client-ip";

  const now = Date.now();
  const record = loginRateLimits.get(ip) ?? { attempts: 0, lockedUntil: 0, lastAttempt: now };

  // Check if IP is currently locked out
  if (record.lockedUntil > now) {
    const remainingMin = Math.ceil((record.lockedUntil - now) / 60000);
    return {
      ok: false,
      error: `Too many failed attempts. Access locked for ${remainingMin} minute${remainingMin === 1 ? "" : "s"}.`,
    };
  }

  // Reset attempt counter if window has passed
  if (now - record.lastAttempt > ATTEMPT_WINDOW_MS) {
    record.attempts = 0;
    record.lockedUntil = 0;
  }

  record.lastAttempt = now;

  const trimmedKey = key.trim();
  const expected = process.env.ADMIN_KEY ?? "";
  const isSuperAdmin = !!expected && key === expected;

  let matchedBarber: { id: string; name: string } | null = null;
  if (!isSuperAdmin && trimmedKey.length > 0) {
    try {
      matchedBarber = await prisma.barber.findFirst({
        where: { accessCode: trimmedKey, active: true },
        select: { id: true, name: true },
      });
    } catch (err) {
      console.error("Barber login lookup failed:", err);
      return {
        ok: false,
        error: toUserFriendlyError(err, "Unable to verify your PIN right now. Please try again in a moment."),
      };
    }
  }

  if (!isSuperAdmin && !matchedBarber) {
    // Artificial 800ms delay to deter automated brute-force scripts
    await new Promise((resolve) => setTimeout(resolve, 800));

    record.attempts += 1;
    const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - record.attempts);

    if (record.attempts >= MAX_FAILED_ATTEMPTS) {
      record.lockedUntil = now + LOCKOUT_MS;
      loginRateLimits.set(ip, record);
      return {
        ok: false,
        error: "Too many failed attempts. Login locked for 15 minutes.",
      };
    }

    loginRateLimits.set(ip, record);
    return {
      ok: false,
      error: `Invalid passkey. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before lockout.`,
    };
  }

  // Clear failed attempts on successful login
  loginRateLimits.delete(ip);

  const store = await cookies();
  if (isSuperAdmin) {
    store.delete(BARBER_COOKIE);
    store.set(ADMIN_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  } else if (matchedBarber) {
    store.delete(ADMIN_COOKIE);
    store.set(BARBER_COOKIE, matchedBarber.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  }

  return { ok: true };
}

export async function adminLogout() {
  const store = await cookies();
  store.delete(ADMIN_COOKIE);
  store.delete(BARBER_COOKIE);
}

export async function getManagementSession(): Promise<ManagementSession> {
  const store = await cookies();
  if (store.get(ADMIN_COOKIE)?.value === "1" && !!process.env.ADMIN_KEY) {
    return { role: "admin" };
  }
  const barberId = store.get(BARBER_COOKIE)?.value;
  if (barberId) {
    const barber = await prisma.barber.findUnique({
      where: { id: barberId },
      select: { id: true, name: true, active: true, accessCode: true },
    });
    if (barber && barber.active && barber.accessCode) {
      return { role: "barber", barberId: barber.id, barberName: barber.name };
    }
  }
  return null;
}

export async function isAdmin(): Promise<boolean> {
  const session = await getManagementSession();
  return session?.role === "admin";
}

export async function fetchAllAppointments() {
  const session = await getManagementSession();
  if (!session) return [];
  return prisma.appointment.findMany({
    where: session.role === "barber" ? { barberId: session.barberId } : undefined,
    include: { service: true, barber: true },
    orderBy: [{ date: "desc" }, { startMin: "desc" }],
    take: 200,
  });
}

export async function setAppointmentStatus(id: string, status: string) {
  const session = await getManagementSession();
  if (!session) return { ok: false as const, error: "Your session has expired. Please sign in again." };

  if (!["pending", "confirmed", "cancelled", "completed"].includes(status)) {
    return { ok: false as const, error: "Please choose a valid appointment status." };
  }

  try {
    if (session.role === "barber") {
      const appt = await prisma.appointment.findUnique({ where: { id }, select: { barberId: true } });
      if (!appt || appt.barberId !== session.barberId) {
        return { ok: false as const, error: "You can only update appointments assigned to you." };
      }
    }

    await prisma.appointment.update({ where: { id }, data: { status } });
    revalidatePath("/b360-mgmt");
    return { ok: true as const };
  } catch (err) {
    console.error("setAppointmentStatus failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not update the appointment status. Please try again.") };
  }
}

export async function fetchAllBarbersAdmin() {
  const session = await getManagementSession();
  if (!session) return [];
  if (session.role === "barber") {
    return prisma.barber.findMany({
      where: { id: session.barberId },
      include: {
        _count: {
          select: { appointments: true },
        },
      },
    });
  }
  return prisma.barber.findMany({
    include: {
      _count: {
        select: { appointments: true },
      },
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
}

export async function createBarber(data: {
  name: string;
  specialty?: string;
  bio?: string;
  photoUrl?: string | null;
  accessCode?: string | null;
  depositETB?: number | null;
  telebirrNumber?: string | null;
  telebirrName?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  bankAccountName?: string | null;
  paymentMethods?: BarberPaymentMethod[] | null;
}) {
  if (!(await isAdmin())) return { ok: false as const, error: "Unauthorized." };

  const name = data.name.trim();
  if (!name) {
    return { ok: false as const, error: "Barber name is required." };
  }

  const accessCode = data.accessCode?.trim() || null;
  if (accessCode && accessCode === (process.env.ADMIN_KEY ?? "")) {
    return { ok: false as const, error: "Barber PIN cannot match the Shop Admin key." };
  }
  if (accessCode) {
    const conflict = await prisma.barber.findUnique({ where: { accessCode }, select: { id: true } });
    if (conflict) {
      return { ok: false as const, error: "That PIN / access code is already used by another barber." };
    }
  }

  const cleanedMethods = (data.paymentMethods ?? [])
    .map((m) => ({
      id: m.id || `pm-${Math.random().toString(36).slice(2, 8)}`,
      label: m.label.trim(),
      accountNumber: m.accountNumber.trim(),
      accountName: m.accountName.trim(),
    }))
    .filter((m) => m.label && m.accountNumber);

  try {
    const barber = await prisma.barber.create({
      data: {
        name,
        specialty: data.specialty?.trim() || "Master Barber",
        bio: data.bio?.trim() || "",
        photoUrl: data.photoUrl?.trim() || null,
        accessCode,
        depositETB: data.depositETB != null && data.depositETB > 0 ? Number(data.depositETB) : null,
        telebirrNumber: data.telebirrNumber?.trim() || null,
        telebirrName: data.telebirrName?.trim() || null,
        bankName: data.bankName?.trim() || null,
        bankAccount: data.bankAccount?.trim() || null,
        bankAccountName: data.bankAccountName?.trim() || null,
        paymentMethods: cleanedMethods.length > 0 ? (cleanedMethods as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        active: true,
      },
    });

    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const, barber };
  } catch (err) {
    console.error("createBarber failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not add the barber right now. Please try again.") };
  }
}

export async function updateBarber(
  id: string,
  data: {
    name?: string;
    specialty?: string;
    bio?: string;
    photoUrl?: string | null;
    active?: boolean;
    accessCode?: string | null;
    depositETB?: number | null;
    telebirrNumber?: string | null;
    telebirrName?: string | null;
    bankName?: string | null;
    bankAccount?: string | null;
    bankAccountName?: string | null;
    paymentMethods?: BarberPaymentMethod[] | null;
  }
) {
  if (!(await isAdmin())) return { ok: false as const, error: "Unauthorized." };

  const existing = await prisma.barber.findUnique({ where: { id } });
  if (!existing) {
    return { ok: false as const, error: "Barber not found." };
  }

  const accessCode = data.accessCode !== undefined ? (data.accessCode?.trim() || null) : undefined;
  if (accessCode && accessCode === (process.env.ADMIN_KEY ?? "")) {
    return { ok: false as const, error: "Barber PIN cannot match the Shop Admin key." };
  }
  if (accessCode) {
    const conflict = await prisma.barber.findFirst({
      where: { accessCode, id: { not: id } },
      select: { id: true },
    });
    if (conflict) {
      return { ok: false as const, error: "That PIN / access code is already used by another barber." };
    }
  }

  const cleanedMethods =
    data.paymentMethods !== undefined
      ? (data.paymentMethods ?? [])
          .map((m) => ({
            id: m.id || `pm-${Math.random().toString(36).slice(2, 8)}`,
            label: m.label.trim(),
            accountNumber: m.accountNumber.trim(),
            accountName: m.accountName.trim(),
          }))
          .filter((m) => m.label && m.accountNumber)
      : undefined;

  try {
    const barber = await prisma.barber.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name.trim() }),
        ...(data.specialty !== undefined && { specialty: data.specialty.trim() }),
        ...(data.bio !== undefined && { bio: data.bio.trim() }),
        ...(data.photoUrl !== undefined && {
          photoUrl: data.photoUrl ? data.photoUrl.trim() : null,
        }),
        ...(data.active !== undefined && { active: data.active }),
        ...(accessCode !== undefined && { accessCode }),
        ...(data.depositETB !== undefined && {
          depositETB: data.depositETB != null && data.depositETB > 0 ? Number(data.depositETB) : null,
        }),
        ...(data.telebirrNumber !== undefined && { telebirrNumber: data.telebirrNumber?.trim() || null }),
        ...(data.telebirrName !== undefined && { telebirrName: data.telebirrName?.trim() || null }),
        ...(data.bankName !== undefined && { bankName: data.bankName?.trim() || null }),
        ...(data.bankAccount !== undefined && { bankAccount: data.bankAccount?.trim() || null }),
        ...(data.bankAccountName !== undefined && { bankAccountName: data.bankAccountName?.trim() || null }),
        ...(cleanedMethods !== undefined && {
          paymentMethods:
            cleanedMethods.length > 0 ? (cleanedMethods as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        }),
      },
    });

    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const, barber };
  } catch (err) {
    console.error("updateBarber failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not save barber details right now. Please try again.") };
  }
}

export async function deleteBarber(id: string) {
  if (!(await isAdmin())) return { ok: false as const, error: "Your admin session has expired. Please sign in again." };

  try {
    const barber = await prisma.barber.findUnique({
      where: { id },
      include: { _count: { select: { appointments: true } } },
    });

    if (!barber) {
      return { ok: false as const, error: "This barber could no longer be found. Please refresh the page." };
    }

    // If barber has appointments, soft-delete to preserve booking records
    if (barber._count.appointments > 0) {
      await prisma.barber.update({
        where: { id },
        data: { active: false },
      });
      revalidatePath("/b360-mgmt");
      revalidatePath("/book");
      return {
        ok: true as const,
        message: `${barber.name} has existing bookings, so their status was set to Inactive to preserve history.`,
        deactivated: true,
      };
    }

    // If no appointments exist, delete safely
    await prisma.barber.delete({ where: { id } });
    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return {
      ok: true as const,
      message: `${barber.name} was successfully removed.`,
      deleted: true,
    };
  } catch (err) {
    console.error("deleteBarber failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not remove this barber right now. Please try again.") };
  }
}

export async function toggleBarberActive(id: string, active: boolean) {
  if (!(await isAdmin())) return { ok: false as const, error: "Your admin session has expired. Please sign in again." };

  try {
    await prisma.barber.update({
      where: { id },
      data: { active },
    });
    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const };
  } catch (err) {
    console.error("toggleBarberActive failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not update barber status right now. Please try again.") };
  }
}

// ---------- Barber Schedule ----------

export type BarberScheduleEntry = {
  id: string;
  barberId: string;
  date: string;
  available: boolean;
  startMin: number | null;
  endMin: number | null;
};

/** Fetch schedule entries for a barber within a date range. */
export async function fetchBarberSchedule(
  barberId: string,
  fromDate: string,
  toDate: string
): Promise<BarberScheduleEntry[]> {
  return prisma.barberSchedule.findMany({
    where: { barberId, date: { gte: fromDate, lte: toDate } },
    orderBy: { date: "asc" },
  });
}

/** Fetch schedule for all barbers for a date range (used by booking page). */
export async function fetchAllBarbersSchedule(
  fromDate: string,
  toDate: string
): Promise<BarberScheduleEntry[]> {
  return prisma.barberSchedule.findMany({
    where: { date: { gte: fromDate, lte: toDate } },
    orderBy: { date: "asc" },
  });
}

/** Update a barber's maximum bookings per day (null = unlimited). */
export async function updateBarberDailyLimit(
  barberId: string,
  maxBookingsPerDay: number | null
) {
  const session = await getManagementSession();
  if (!session || (session.role === "barber" && session.barberId !== barberId)) {
    return {
      ok: false as const,
      error: "Your session has expired or you don't have permission to update this limit.",
    };
  }

  if (
    maxBookingsPerDay !== null &&
    (!Number.isInteger(maxBookingsPerDay) || maxBookingsPerDay < 1 || maxBookingsPerDay > 32)
  ) {
    return {
      ok: false as const,
      error: "Please enter a daily limit between 1 and 32, or choose Unlimited.",
    };
  }

  try {
    await prisma.barber.update({
      where: { id: barberId },
      data: { maxBookingsPerDay },
    });
    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const };
  } catch (err) {
    console.error("updateBarberDailyLimit failed:", err);
    return {
      ok: false as const,
      error: toUserFriendlyError(err, "Could not update the daily booking limit right now. Please try again."),
    };
  }
}

/** Upsert a single day's schedule for a barber. */
export async function setBarberDaySchedule(
  barberId: string,
  date: string,
  data: { available: boolean; startMin?: number | null; endMin?: number | null }
) {
  const session = await getManagementSession();
  if (!session || (session.role === "barber" && session.barberId !== barberId)) {
    return { ok: false as const, error: "Unauthorized." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false as const, error: "Invalid date." };

  try {
    const entry = await prisma.barberSchedule.upsert({
      where: { barberId_date: { barberId, date } },
      update: {
        available: data.available,
        startMin: data.startMin ?? null,
        endMin: data.endMin ?? null,
      },
      create: {
        barberId,
        date,
        available: data.available,
        startMin: data.startMin ?? null,
        endMin: data.endMin ?? null,
      },
    });

    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const, entry };
  } catch (err) {
    console.error("setBarberDaySchedule failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not update that day's schedule. Please try again.") };
  }
}

/** Delete a schedule entry (reverts that day to default: available, shop hours). */
export async function deleteBarberDaySchedule(barberId: string, date: string) {
  const session = await getManagementSession();
  if (!session || (session.role === "barber" && session.barberId !== barberId)) {
    return { ok: false as const, error: "Your session has expired or you don't have permission to edit this schedule." };
  }

  try {
    await prisma.barberSchedule.deleteMany({ where: { barberId, date } });
    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const };
  } catch (err) {
    console.error("deleteBarberDaySchedule failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not update that day's schedule. Please try again.") };
  }
}

/** Copy one week's schedule forward by 7 days for a barber. */
export async function copyBarberScheduleWeek(barberId: string, fromDate: string) {
  const session = await getManagementSession();
  if (!session || (session.role === "barber" && session.barberId !== barberId)) {
    return { ok: false as const, error: "Your session has expired or you don't have permission to edit this schedule." };
  }

  const toDate = addDays(fromDate, 6);

  try {
    const entries = await prisma.barberSchedule.findMany({
      where: { barberId, date: { gte: fromDate, lte: toDate } },
    });

    if (entries.length === 0) return { ok: true as const, copied: 0 };

    const nextWeekEntries = entries.map((e) => ({
      barberId: e.barberId,
      date: addDays(e.date, 7),
      available: e.available,
      startMin: e.startMin,
      endMin: e.endMin,
    }));

    await Promise.all(
      nextWeekEntries.map((e) =>
        prisma.barberSchedule.upsert({
          where: { barberId_date: { barberId: e.barberId, date: e.date } },
          update: { available: e.available, startMin: e.startMin, endMin: e.endMin },
          create: e,
        })
      )
    );

    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    return { ok: true as const, copied: nextWeekEntries.length };
  } catch (err) {
    console.error("copyBarberScheduleWeek failed:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not copy the week's schedule. Please try again.") };
  }
}

/**
 * Returns barber IDs that have no schedule entries in the upcoming 7 days.
 * Used for the admin warning banner.
 */
export async function fetchUnsscheduledBarbers(fromDate: string): Promise<string[]> {
  const toDate = addDays(fromDate, 6);

  const allBarbers = await prisma.barber.findMany({
    where: { active: true },
    select: { id: true },
  });

  const scheduled = await prisma.barberSchedule.findMany({
    where: {
      date: { gte: fromDate, lte: toDate },
      available: true,
    },
    select: { barberId: true },
    distinct: ["barberId"],
  });

  const scheduledIds = new Set(scheduled.map((s) => s.barberId));
  return allBarbers.filter((b) => !scheduledIds.has(b.id)).map((b) => b.id);
}

// ─────────────────────────────────────────────────────────────────────────────
// Shop & Payment Configuration Settings
// ─────────────────────────────────────────────────────────────────────────────

export type { ShopSettingsData };

export async function fetchShopSettings(): Promise<ShopSettingsData> {
  try {
    const s = await prisma.shopSettings.findUnique({ where: { id: "default" } });
    if (!s) return DEFAULT_SHOP_SETTINGS;
    return {
      depositETB: s.depositETB,
      telebirrNumber: s.telebirrNumber,
      telebirrName: s.telebirrName,
      bankName: s.bankName ?? DEFAULT_SHOP_SETTINGS.bankName,
      cbeAccount: s.cbeAccount,
      cbeName: s.cbeName,
      phone: s.phone,
      email: s.email,
      addressStreet: s.addressStreet,
      addressSuite: s.addressSuite,
      addressCity: s.addressCity,
    };
  } catch {
    return DEFAULT_SHOP_SETTINGS;
  }
}

export async function updateShopSettings(data: Partial<ShopSettingsData>) {
  if (!(await isAdmin())) return { ok: false as const, error: "Your admin session has expired. Please sign in again." };

  try {
    await prisma.shopSettings.upsert({
      where: { id: "default" },
      update: {
        ...(data.depositETB !== undefined && { depositETB: Number(data.depositETB) }),
        ...(data.telebirrNumber !== undefined && { telebirrNumber: data.telebirrNumber.trim() }),
        ...(data.telebirrName !== undefined && { telebirrName: data.telebirrName.trim() }),
        ...(data.bankName !== undefined && { bankName: data.bankName.trim() }),
        ...(data.cbeAccount !== undefined && { cbeAccount: data.cbeAccount.trim() }),
        ...(data.cbeName !== undefined && { cbeName: data.cbeName.trim() }),
        ...(data.phone !== undefined && { phone: data.phone.trim() }),
        ...(data.email !== undefined && { email: data.email.trim() }),
        ...(data.addressStreet !== undefined && { addressStreet: data.addressStreet.trim() }),
        ...(data.addressSuite !== undefined && { addressSuite: data.addressSuite.trim() }),
        ...(data.addressCity !== undefined && { addressCity: data.addressCity.trim() }),
      },
      create: {
        id: "default",
        depositETB: Number(data.depositETB ?? DEFAULT_SHOP_SETTINGS.depositETB),
        telebirrNumber: data.telebirrNumber?.trim() ?? DEFAULT_SHOP_SETTINGS.telebirrNumber,
        telebirrName: data.telebirrName?.trim() ?? DEFAULT_SHOP_SETTINGS.telebirrName,
        bankName: data.bankName?.trim() ?? DEFAULT_SHOP_SETTINGS.bankName,
        cbeAccount: data.cbeAccount?.trim() ?? DEFAULT_SHOP_SETTINGS.cbeAccount,
        cbeName: data.cbeName?.trim() ?? DEFAULT_SHOP_SETTINGS.cbeName,
        phone: data.phone?.trim() ?? DEFAULT_SHOP_SETTINGS.phone,
        email: data.email?.trim() ?? DEFAULT_SHOP_SETTINGS.email,
        addressStreet: data.addressStreet?.trim() ?? DEFAULT_SHOP_SETTINGS.addressStreet,
        addressSuite: data.addressSuite?.trim() ?? DEFAULT_SHOP_SETTINGS.addressSuite,
        addressCity: data.addressCity?.trim() ?? DEFAULT_SHOP_SETTINGS.addressCity,
      },
    });

    revalidatePath("/b360-mgmt");
    revalidatePath("/book");
    revalidatePath("/");
    return { ok: true as const };
  } catch (err) {
    console.error("Failed to update shop settings:", err);
    return { ok: false as const, error: toUserFriendlyError(err, "Could not save shop settings right now. Please try again.") };
  }
}
