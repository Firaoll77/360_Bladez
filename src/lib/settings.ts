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
