import { relations, sql } from 'drizzle-orm';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const LOG_TYPES = [
  'weight',
  'symptom',
  'diet',
  'deworming',
  'vaccine',
] as const;
export type HealthLogType = (typeof LOG_TYPES)[number];

export const pets = sqliteTable(
  'pets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    deviceId: text('device_id'),
    name: text('name').notNull(),
    species: text('species').notNull().default('Felis catus'),
    breed: text('breed').notNull().default('Indie'),
    dob: text('dob').notNull(), // ISO 8601 date string (YYYY-MM-DD)
    vaccinated: integer('vaccinated', { mode: 'boolean' })
      .notNull()
      .default(false),
    neutered: integer('neutered', { mode: 'boolean' }).notNull().default(false),
    deceased: integer('deceased', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('pets_device_id_idx').on(table.deviceId)]
);

export const healthLogs = sqliteTable(
  'health_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    petId: integer('pet_id')
      .notNull()
      .references(() => pets.id, { onDelete: 'cascade' }),
    timestamp: integer('timestamp', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    logType: text('log_type', { enum: LOG_TYPES }).notNull(),
    numericValue: real('numeric_value'),
    notes: text('notes'),
  },
  (table) => [
    index('health_logs_pet_type_ts_idx').on(
      table.petId,
      table.logType,
      table.timestamp
    ),
  ]
);

export const labReports = sqliteTable(
  'lab_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    petId: integer('pet_id')
      .notNull()
      .references(() => pets.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull().default('lab-report.pdf'),
    uploadedAt: text('uploaded_at').notNull().default(''),
    date: text('date'), // ISO 8601 date string (YYYY-MM-DD), nullable if absent on OCR
    reportType: text('report_type'),
    summary: text('summary').notNull().default(''),
    abnormalValuesJson: text('abnormal_values_json').notNull().default('[]'),
    parametersJson: text('parameters_json').notNull().default('[]'),
    findingsJson: text('findings_json').notNull().default('[]'),
    impression: text('impression'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    bunLevel: real('bun_level'),
    creaLevel: real('crea_level'),
    altLevel: real('alt_level'),
  },
  (table) => [
    index('lab_reports_pet_date_idx').on(table.petId, table.date),
    index('lab_reports_pet_created_idx').on(
      table.petId,
      table.createdAt,
      table.id
    ),
  ]
);

export const petsRelations = relations(pets, ({ many }) => ({
  healthLogs: many(healthLogs),
  labReports: many(labReports),
}));

export const healthLogsRelations = relations(healthLogs, ({ one }) => ({
  pet: one(pets, {
    fields: [healthLogs.petId],
    references: [pets.id],
  }),
}));

export const labReportsRelations = relations(labReports, ({ one }) => ({
  pet: one(pets, {
    fields: [labReports.petId],
    references: [pets.id],
  }),
}));

export type Pet = typeof pets.$inferSelect;
export type NewPet = typeof pets.$inferInsert;

export type HealthLog = typeof healthLogs.$inferSelect;
export type NewHealthLog = typeof healthLogs.$inferInsert;

export type LabReport = typeof labReports.$inferSelect;
export type NewLabReport = typeof labReports.$inferInsert;
