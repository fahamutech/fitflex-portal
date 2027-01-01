// What each kind of event needs (fitflex-functions docs/events-more-types.md; server twin: src/shared/events-types.mjs).
// The first five types are running events and behave exactly as before. The others exist only while the server says so
// (`moreTypes` on GET /events/options, its EVENTS_MORE_TYPES switch), so the portal needs no build flag of its own.
import type { EventsOptions, EventType } from '@/lib/api';
import { messages, type MessageKey } from '@/lib/i18n';

export const EVENT_TYPES: EventType[] = ['road', 'trail', 'fun', 'charity', 'virtual'];
export const MORE_EVENT_TYPES: EventType[] = ['meetup', 'indoor_cycling', 'group_workout', 'jog_walk', 'cycling', 'hiking'];
const ALL_TYPES = [...EVENT_TYPES, ...MORE_EVENT_TYPES];

export type TypeGroup = 'running' | 'class' | 'social' | 'outdoor';
/** What a row of step 3 is called: a race category, a session (class, meet-up) or a group (jogging, hiking). */
export type TypeWords = 'session' | 'group' | null;
export type TypeProfile = {
  group: TypeGroup; distance: 'required' | 'optional' | 'none'; /** Anything to publish afterwards. */ results: boolean;
  /** Asks for a route (link, picture). */ route: boolean; /** Offers the step for things people collect (race kit, T-shirt). */ kit: boolean; words: TypeWords;
};
const RUNNING: TypeProfile = { group: 'running', distance: 'required', results: true, route: true, kit: true, words: null };
const PROFILES: Partial<Record<EventType, TypeProfile>> = {
  meetup: { group: 'social', distance: 'none', results: false, route: false, kit: false, words: 'session' },
  indoor_cycling: { group: 'class', distance: 'none', results: false, route: false, kit: false, words: 'session' },
  group_workout: { group: 'class', distance: 'none', results: false, route: false, kit: false, words: 'session' },
  jog_walk: { group: 'social', distance: 'optional', results: false, route: true, kit: true, words: 'group' },
  cycling: { group: 'outdoor', distance: 'required', results: true, route: true, kit: true, words: null },
  hiking: { group: 'outdoor', distance: 'optional', results: false, route: true, kit: true, words: 'group' },
};
/** An unknown or missing type is read as a running type: the strictest rules, as on the server. */
export const typeProfile = (type: string | null | undefined): TypeProfile => PROFILES[type as EventType] ?? RUNNING;
export const isMoreType = (type: string | null | undefined) => MORE_EVENT_TYPES.includes(type as EventType);
/** Changing one into the other changes nothing people signed up for (the server refuses any other change after the draft). */
export const sameKind = (a: string | null | undefined, b: string | null | undefined) => {
  const key = (p: TypeProfile) => `${p.group}|${p.distance}|${p.results}`;
  return key(typeProfile(a)) === key(typeProfile(b));
};

/** The added types this server offers; empty while its switch is off. A type this build does not know is left out. */
export const moreTypesOf = (options: Pick<EventsOptions, 'moreTypes'> | null | undefined): EventType[] => MORE_EVENT_TYPES.filter(type => options?.moreTypes?.includes(type));
/** Every type to offer in a list or filter. */
export const typesOf = (options: Pick<EventsOptions, 'moreTypes'> | null | undefined): EventType[] => [...EVENT_TYPES, ...moreTypesOf(options)];
export const TYPE_GROUPS: TypeGroup[] = ['running', 'class', 'social', 'outdoor'];
export const typeGroupKey = (group: TypeGroup) => `events.typeGroup.${group}` as MessageKey;
/** The name of a type. No type yet reads as before; a type this build does not know reads "Other event", never as a race. */
export const typeKey = (type: string | null | undefined) => `events.type.${!type ? 'road' : ALL_TYPES.includes(type as EventType) ? type : 'other'}` as MessageKey;
export const typeHintKey = (type: string | null | undefined): MessageKey | null => (isMoreType(type) ? `events.type.${type}.hint` as MessageKey : null);

/**
 * Scanning a ticket of this event means "this person is here", not "this person took their kit": the added types
 * without a kit (server twin: isDoorCheckIn). Everything else about the desk is the same.
 */
export const isDoorCheckIn = (event: { type?: string | null; kitProvided?: boolean } | null | undefined) => !!event && isMoreType(event.type) && event.kitProvided !== true;

type T = (key: MessageKey) => string;
/** `key.words` where that wording exists, else `key`: "Categories" becomes "Sessions" for a class, and stays itself for a race. */
export const wordedKey = (key: MessageKey, words: string | null | undefined): MessageKey => {
  const own = `${key}.${words}`;
  return words && own in messages.en ? (own as MessageKey) : key;
};
/** A `t` that prefers the wording of this kind of event. */
export const withWords = (t: T, words: string | null | undefined): T => (words ? key => t(wordedKey(key, words)) : t);
