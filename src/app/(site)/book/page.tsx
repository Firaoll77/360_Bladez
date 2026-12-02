import type { Metadata } from "next";
import type { Barber, Service } from "@prisma/client";
import { prisma } from "@/lib/db";
import { todayEat, addDays, minutesNowEat } from "@/lib/time";
import { fetchBarbers, fetchShopSettings } from "@/lib/actions";
import { DEFAULT_SHOP_SETTINGS, type ShopSettingsData } from "@/lib/settings";
import { BookingWizard } from "@/components/booking-wizard";

type PublicBarber = Omit<Barber, "accessCode">;

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Book an Appointment — 360°_Bladez",
};

const DEFAULT_SERVICES: Service[] = [
  {
    id: "svc-standard-appointment",
    name: "Standard Appointment",
    description: "Full haircut, grooming, and style consultation with your barber.",
    durationMin: 30,
    priceETB: 800,
    active: true,
  },
];

const DEFAULT_BARBERS: PublicBarber[] = [
  {
    id: "barber-kaleb-t",
    name: "Kaleb T.",
    specialty: "Fades & Design",
    bio: "Award-winning fade specialist with 8 years behind the chair.",
    photoUrl: "/barbers/kaleb.jpg",
    active: true,
    maxBookingsPerDay: null,
    depositETB: null,
    telebirrNumber: null,
    telebirrName: null,
    bankName: null,
    bankAccount: null,
    bankAccountName: null,
    paymentMethods: null,
  },
  {
    id: "barber-yonatan-b",
    name: "Yonatan B.",
    specialty: "Classic Cuts",
    bio: "Traditional barbering with a modern edge.",
    photoUrl: "/barbers/yonatan.jpg",
    active: true,
    maxBookingsPerDay: null,
    depositETB: null,
    telebirrNumber: null,
    telebirrName: null,
    bankName: null,
    bankAccount: null,
    bankAccountName: null,
    paymentMethods: null,
  },
  {
    id: "barber-dawit-m",
    name: "Dawit M.",
    specialty: "Beard & Shave",
    bio: "Hot-towel shaves and beard artistry.",
    photoUrl: "/barbers/dawit.jpg",
    active: true,
    maxBookingsPerDay: null,
    depositETB: null,
    telebirrNumber: null,
    telebirrName: null,
    bankName: null,
    bankAccount: null,
    bankAccountName: null,
    paymentMethods: null,
  },
  {
    id: "barber-samuel-a",
    name: "Samuel A.",
    specialty: "Kids & Family",
    bio: "Gentle hands, patient spirit — great with kids.",
    photoUrl: "/barbers/samuel.jpg",
    active: true,
    maxBookingsPerDay: null,
    depositETB: null,
    telebirrNumber: null,
    telebirrName: null,
    bankName: null,
    bankAccount: null,
    bankAccountName: null,
    paymentMethods: null,
  },
];

export default async function BookPage() {
  let services: Service[] = DEFAULT_SERVICES;
  let barbers: PublicBarber[] = DEFAULT_BARBERS;
  let settings: ShopSettingsData = DEFAULT_SHOP_SETTINGS;

  try {
    const [dbSettings, dbServices, dbBarbers] = await Promise.all([
      fetchShopSettings(),
      prisma.service.findMany({ where: { active: true }, orderBy: { priceETB: "asc" } }),
      fetchBarbers(),
    ]);
    if (dbSettings) settings = dbSettings;
    if (dbServices.length > 0) services = dbServices;
    if (dbBarbers.length > 0) barbers = dbBarbers;
  } catch (error) {
    console.warn("Database connection unavailable, falling back to defaults:", error);
  }

  const today = todayEat();
  const nowMin = minutesNowEat();
  const maxDate = addDays(today, 60);

  return (
    <section className="min-h-screen bg-bg">
      <div className="mx-auto max-w-3xl px-6 pb-20 pt-24">
        <h1 className="font-display text-5xl text-ink md:text-6xl">Book a Chair</h1>
        <p className="mt-3 text-ink-soft">
          Choose your barber, pick a date and time, then enter your details.
          All times are East Africa Time (Addis Ababa).
        </p>
        <div className="mt-8">
          <BookingWizard
            services={services}
            barbers={barbers}
            today={today}
            nowMin={nowMin}
            maxDate={maxDate}
            settings={settings}
          />
        </div>
      </div>
    </section>
  );
}
