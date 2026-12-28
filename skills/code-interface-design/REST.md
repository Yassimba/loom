# REST and HTTP APIs

The REST branch of [`code-interface-design`](SKILL.md): how each rule there reads when the call site is an HTTP request. A caller of a REST API holds the same small concept budget; the address, the method and the response body are what the caller reads.

## Concepts are resources

- **One resource per concept.** Each noun of the concept list is one resource with one address. A resource is a thing of the domain, named with the caller's word, as a plural noun: `/orders`, `/orders/42`.
- **One form of each name.** One plural form, one case style and one name for each field in each resource: `created_at` in one place is `created_at` in each place.
- **Nest only what cannot exist alone.** `/orders/42/lines` when a line has no meaning with no order; else a top resource with a filter.
- **A derived or fetched value is a field.** The caller reads it as each other field; where it comes from stays inside.

## Verbs are the standard methods

Five standard methods cover most of an API. A caller who knows them for one resource knows them for each resource:

| Action | Request | Safe to send again |
| --- | --- | --- |
| Get one | `GET /orders/42` | yes |
| List | `GET /orders?status=late` | yes |
| Create | `POST /orders` | with an idempotency key |
| Update | `PATCH /orders/42` | yes, when it sets values |
| Delete | `DELETE /orders/42` | yes |

- **A custom method is the last choice.** First ask if the action is the creation of another resource (`POST /cancellations`). Add a custom method (`POST /orders/42:cancel`) only when the report names the standard method that could not express the action.
- **One or many with one shape.** A list reads many; a filter selects. A bulk change takes the same body in a list, at the same address.

## One shape for each recurring thing

Each of these has exactly one form in the whole API, so a caller learns it one time:

- **Errors**: the problem details format of RFC 9457 (`application/problem+json`): `type` is the stable code that code and agents branch on, `title` and `detail` give the cause, and an extension field names the next action. The HTTP status gives the class only.
- **Lists**: one envelope, one way to page (a cursor for large or changing sets), one syntax for filter and sort.
- **Times, ids, money, units**: one format each, with the unit in the field name or in the value.
- **Empty**: an explicit `null` or empty list for "no value"; an error for "could not find out".

## Defaults and cost

- **The default request is small and safe.** A `GET` with no parameters gives a bounded page with the common fields. A caller asks for more fields or related resources by name.
- **The method tells the cost and the effect.** `GET` changes nothing. A request that starts long work answers at once with a resource the caller can read for progress.
- **A retry is safe.** Each change is idempotent by its method, or accepts an idempotency key, so a caller who gets no answer sends it again.
- **A whole answer or an error.** A list that was cut says so with the cursor of the next page; each item is in the answer or behind that cursor.

## For agents

- **A machine-readable description** (OpenAPI) is the one page: each resource, field, error code and example in it.
- **Typed, closed values.** An enum in the description replaces free text that an agent has to guess.
- **Links over rules.** A response carries the id or the address of each related resource, so the next request needs no rule from memory.
