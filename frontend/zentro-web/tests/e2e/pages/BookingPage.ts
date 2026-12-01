import { expect, type Locator, type Page } from '@playwright/test';

export interface AddressDetails {
  pickupAddress: string;
  pickupPhone: string;
  dropoffAddress: string;
  recipientName: string;
  recipientPhone: string;
  contactName?: string;
}

/** Customer "Send parcel" wizard: Addresses → Parcel details → Review & confirm → Pickup booked. */
export class BookingPage {
  readonly feeSummary: Locator;
  readonly weightInput: Locator;
  readonly destinationSelect: Locator;

  constructor(readonly page: Page) {
    this.feeSummary = page.getByRole('complementary', { name: 'Fee summary' });
    this.weightInput = page.getByLabel('Weight (kg)');
    this.destinationSelect = page.getByLabel('Destination');
  }

  async goto(query = '') {
    await this.page.goto(`/customer/send${query}`);
    await expect(this.page.getByRole('heading', { level: 1 })).toContainText('doorstep pickup', { timeout: 15000 });
  }

  field(label: string) { return this.page.getByLabel(label, { exact: true }); }
  step(name: RegExp) { return this.page.getByRole('button', { name }); }
  get continueButton() { return this.page.getByRole('button', { name: /Continue to parcel details/ }); }
  get reviewButton() { return this.page.getByRole('button', { name: /Review booking/ }); }
  get confirmButton() { return this.page.getByRole('button', { name: /Confirm & book pickup/ }); }

  async fillAddresses(details: AddressDetails) {
    await this.field('Pickup address').fill(details.pickupAddress);
    if (details.contactName !== undefined) await this.field('Contact name').fill(details.contactName);
    await this.field('Contact phone').fill(details.pickupPhone);
    await this.field('Drop-off address').fill(details.dropoffAddress);
    await this.field('Recipient name').fill(details.recipientName);
    await this.field('Recipient phone').fill(details.recipientPhone);
  }

  /** Step 2 with a weight; waits until the S2 quote shows `total` in the fee summary. */
  async fillParcel(weightKg: string, total?: string) {
    await this.continueButton.click();
    await this.weightInput.fill(weightKg);
    if (total) await expect(this.feeSummary).toContainText(total);
  }

  async review() {
    await this.reviewButton.click();
    await expect(this.page.getByRole('heading', { name: 'Review & confirm' })).toBeVisible();
  }

  /** Ticks the prohibited-items confirmation, books and returns the tracking number shown. */
  async confirm() {
    await this.page.getByLabel(/no prohibited items/).check();
    await this.confirmButton.click();
    await expect(this.page.getByRole('heading', { name: 'Pickup booked!' })).toBeVisible({ timeout: 15000 });
    return (await this.page.getByLabel('Tracking number', { exact: true }).textContent())?.trim() ?? '';
  }
}
