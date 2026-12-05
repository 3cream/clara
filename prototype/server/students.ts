// Clara's memory of each student, kept in a JSON file on this server (data/students.json).
// Only schoolwork-related facts: what they're learning, where they get stuck, goals, light
// interests for word problems. A parent can see and delete everything at /parent.

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type NoteKind = "goal" | "strength" | "struggle" | "interest" | "preference" | "other";
export const NOTE_KINDS: NoteKind[] = ["goal", "strength", "struggle", "interest", "preference", "other"];

export interface Note { id: string; kind: NoteKind; text: string; at: string }
export interface CallRecord { at: string; seconds: number; summary: string }
export interface Student {
  id: string;
  name: string;
  grade?: string;
  createdAt: string;
  updatedAt: string;
  notes: Note[];
  calls: CallRecord[];
}

const MAX_NOTES = 60;
const MAX_CALLS = 30;
const FILE =
  process.env.STUDENTS_FILE ??
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/students.json");

let students: Student[] = load();

function load(): Student[] {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(data.students) ? data.students : [];
  } catch {
    return [];
  }
}

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ students }, null, 2));
  fs.renameSync(tmp, FILE);
}

const now = () => new Date().toISOString();
const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** Personal details Clara must never store: contact info, addresses, passwords and the like. */
export function looksPrivate(text: string): boolean {
  return (
    /\S+@\S+\.\S+/.test(text) || // email
    /(\d[\s().-]*){7,}/.test(text) || // phone or long ID number
    /\b\d+\s+\w+\s+(street|st|avenue|ave|road|rd|lane|ln|drive|dr|court|ct|boulevard|blvd)\b/i.test(text) ||
    /\b(password|passcode|social security|address is|i live (at|on))\b/i.test(text)
  );
}

export function listStudents() {
  return students
    .map((s) => ({ id: s.id, name: s.name, grade: s.grade, lastCallAt: s.calls.at(-1)?.at ?? null }))
    .sort((a, b) => (b.lastCallAt ?? "").localeCompare(a.lastCallAt ?? ""));
}

export const getStudent = (id: string) => students.find((s) => s.id === id);

export function createStudent(name: string, grade?: string): Student {
  const s: Student = {
    id: randomUUID(),
    name: clean(name, 40),
    grade: grade ? clean(grade, 20) : undefined,
    createdAt: now(),
    updatedAt: now(),
    notes: [],
    calls: [],
  };
  students.push(s);
  save();
  return s;
}

export function updateStudent(id: string, patch: { name?: string; grade?: string }) {
  const s = getStudent(id);
  if (!s) return undefined;
  if (patch.name) s.name = clean(patch.name, 40);
  if (patch.grade) s.grade = clean(patch.grade, 20);
  s.updatedAt = now();
  save();
  return s;
}

export function addNote(id: string, kind: NoteKind, text: string): Note | string {
  const s = getStudent(id);
  if (!s) return "No student profile yet. Save their first name with set_student_profile first.";
  const t = clean(text, 200);
  if (!t) return "Empty note.";
  if (looksPrivate(t)) return "Not saved: that looks like private personal information. Only remember things about their learning.";
  const dup = s.notes.find((n) => n.text.toLowerCase() === t.toLowerCase());
  if (dup) return dup;
  const note: Note = { id: randomUUID(), kind, text: t, at: now() };
  s.notes.push(note);
  if (s.notes.length > MAX_NOTES) s.notes.splice(0, s.notes.length - MAX_NOTES);
  s.updatedAt = now();
  save();
  return note;
}

export function deleteNote(id: string, noteId: string): boolean {
  const s = getStudent(id);
  if (!s) return false;
  const before = s.notes.length;
  s.notes = s.notes.filter((n) => n.id !== noteId);
  if (s.notes.length === before) return false;
  s.updatedAt = now();
  save();
  return true;
}

export function deleteStudent(id: string): boolean {
  const before = students.length;
  students = students.filter((s) => s.id !== id);
  if (students.length === before) return false;
  save();
  return true;
}

export function addCall(id: string, seconds: number, summary: string) {
  const s = getStudent(id);
  if (!s) return;
  s.calls.push({ at: now(), seconds: Math.max(0, Math.round(seconds)), summary: clean(summary, 600) });
  if (s.calls.length > MAX_CALLS) s.calls.splice(0, s.calls.length - MAX_CALLS);
  s.updatedAt = now();
  save();
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

/** What Clara is told at the start of a call. Sent as a bracketed app note, not in the system prompt. */
export function briefing(s: Student | undefined): string {
  if (!s) {
    return "[New student: you don't know them yet. Early on, ask their first name and grade, and save them with set_student_profile.]";
  }
  const lines = [`[Returning student: ${s.name}${s.grade ? `, grade ${s.grade}` : ""}.`];
  if (s.notes.length) {
    lines.push("What you remember about them:");
    for (const n of s.notes.slice(-40)) lines.push(`- (${n.kind}) ${n.text}`);
  }
  const recent = s.calls.filter((c) => c.summary).slice(-3);
  if (recent.length) {
    lines.push("Your last calls:");
    for (const c of recent) lines.push(`- ${day(c.at)}: ${c.summary}`);
  }
  lines.push("Greet them by name like you remember them, and offer to pick up where you left off, but let them choose what to work on today.]");
  return lines.join("\n");
}
