# CheeseFork Data Flow, Firestore Schema & Backend Architecture

## 1. Cloud Firestore Data Model

CheeseFork utilizes Google Cloud Firestore as its primary real-time database. The schema is organized into root collections and sub-collections structured to balance data privacy with real-time collaborative queries.

```
Firestore Root
├── users/ (Collection)
│   └── {userId}/ (Document: User Profile & Friends)
│       └── semesters/ (Sub-collection)
│           └── {semesterId}/ (Document: Schedule Selections per Semester)
├── permissionLevels/ (Collection: Dynamic Role & Privilege Registry)
│   └── {levelId}/ (Document: Role Definition, e.g. "0", "1", "2")
├── courseFeedback/ (Collection: Course Reviews)
│   └── {courseId}/ (Document: List of Student Review Posts)
└── courseFeedbackReports/ (Collection: Review Moderation Reports)
    └── {courseId}/ (Document: Abuse/Moderation Reports)
```

### 1.1 Document Specifications

#### Collection: `users/{userId}`
*Document ID:* Firebase Auth UID (`request.auth.uid`).
*Security:* Public read (to allow schedule sharing and friend lookup). Owner update with strict field validation (`hasOnlyAllowedFields`). Privilege level (`level`) can only be modified by administrators.

| Field | Type | Description |
| :--- | :--- | :--- |
| `uid` | `string` | User's Firebase Auth UID. |
| `displayName` | `string` | Public display name inherited from Auth or custom profile. |
| `username` | `string` | Custom chosen username within Personal Area. |
| `usernameLower` | `string` | Lowercase username for case-insensitive friend lookup. |
| `email` | `string` | User email address. |
| `level` | `number` | Authorization level (`0`: User, `1`: Admin, `2`: Atmosphere/Special). |
| `friends` | `string[]` | UIDs of confirmed mutual friends (max 500). |
| `incomingRequests` | `string[]` | UIDs of pending incoming friend requests. |
| `outgoingRequests` | `string[]` | UIDs of sent friend requests awaiting confirmation. |
| `lastSeen` | `timestamp` | Server timestamp updated upon user session initialization. |

#### Sub-collection: `users/{userId}/semesters/{semesterId}`
*Document ID:* Academic semester identifier (e.g., `"202601"`).
*Security:* Public read (to enable viewing shared schedules via `?uid={userId}`). Writable only by document owner (`isOwner(userId)`).
*Indexed by Collection Group:* Indexed globally via `collectionGroup('semesters')` to compute aggregate course enrollment density.

| Field | Type | Description |
| :--- | :--- | :--- |
| `displayName` | `string` | Public name attached to the schedule snapshot. |
| `{semester}_courses` | `string[]` | Ordered list of enrolled course codes (e.g. `["02340118", "01040031"]`). |
| `{semester}_{courseId}` | `map` | Key-value map of selected lesson groups (e.g. `{"lecture": "10", "tutorial": "11"}`). |
| `{semester}_custom_events` | `map` | User-defined custom schedule blocks (title, start, end, days). |
| `{semester}_metadata_{courseId}` | `map` | Cached syllabus and lesson time snapshot for change-detection diffing. |

#### Collection: `permissionLevels/{levelId}`
*Document ID:* Stringified numeric level (e.g. `"0"`, `"1"`, `"2"`).
*Security:* Read allowed for all authenticated users. Create/update/delete restricted to administrators.

| Field | Type | Description |
| :--- | :--- | :--- |
| `level` | `number` | Numeric level identifier. |
| `name` | `string` | Unique role identifier (`user`, `admin`, `atmosphere`). |
| `description` | `string` | Human-readable role label displayed in tooltips (e.g. "א. אווירה", "מנהל מערכת"). |
| `isStandard` | `boolean` | If true, treated as standard user without hover tooltip badge. |
| `badgeClass` | `string` | CSS class for badge rendering. |
| `gradientClass` | `string` | CSS class for gradient name presentation. |

---

## 2. Caching & State Layers

### 2.1 In-Memory Caching (`PersonalArea.profilesCache`)
`PersonalArea` maintains an in-memory dictionary mapping `uid -> UserProfileDoc`. This cache stores user display names, email addresses, and permission levels.
- **Problem Identified in Audit:** Cache entries were previously bypassed in `loadReferencedProfiles`, causing repeated `.get()` network calls for known friends on every snapshot event.
- **Target Behavior:** Check `profilesCache[uid]` before issuing remote requests; only un-cached UIDs trigger Firestore document reads.

### 2.2 Local Storage Fallback
When running offline, signed out, or in private browsing sessions:
- `lastSelectedSemester`: Stores the last visited academic term.
- `dontShowIntro`: Timestamp flag suppressing the first-time user tutorial.
- Schedule sessions fallback to `localStorage` when Firebase Authentication is unavailable.

---

## 3. End-to-End Sequence Diagrams

### 3.1 Course Filtering & Schedule Rendering

```mermaid
sequenceDiagram
    autonumber
    actor User as Student
    participant CS as CourseSelect
    participant CM as CourseManager
    participant CBL as CourseButtonList
    participant CC as CourseCalendar
    participant CEI as CourseExamInfo
    participant FS as Firestore (semesters)

    User->>CS: Types search query or opens filter modal
    CS->>CM: filterCourses(filters)
    Note over CM: Evaluates prerequisites, exams,<br/>study framework, & linked courses
    CM-->>CS: Returns matching course numbers
    CS->>CS: Updates dropdown option list
    User->>CS: Selects course (e.g., 02340118)
    CS->>CBL: addCourse(02340118)
    CS->>CC: addCourse(02340118)
    CS->>CEI: renderCourses(selectedCourses)
    CBL->>FS: Saves course to users/{uid}/semesters/{semesterId}
    CC->>CC: Renders lesson blocks on calendar grid
```

---

### 3.2 Friend Schedule Viewing & Synchronization

```mermaid
sequenceDiagram
    autonumber
    actor User as Student
    participant PA as PersonalArea
    participant Main as cheesefork.js
    participant CBL as CourseButtonList
    participant CC as CourseCalendar
    participant FS as Firestore

    User->>PA: Clicks "View Schedule" on Friend profile
    PA->>Main: cheeseForkViewFriendSchedule(friendUid, friendName)
    Main->>Main: Backs up own session into ownSavedSession
    Main->>CBL: setReadonly(true)
    Main->>CC: setReadonly(true)
    Main->>FS: Subscribes to users/{friendUid}/semesters/{currentSemester}
    FS-->>Main: Returns friend's schedule document
    Main->>CC: Loads friend's courses & selected lessons
    Main->>Main: recomputeCourseStudentCounts()
    Note over Main,CC: Highlights mutual/shared lessons<br/>with "shared with me" person icon
    User->>Main: Clicks "Return to my schedule" banner
    Main->>FS: Unsubscribes from friend doc
    Main->>CC: Restores ownSavedSession
    Main->>CBL: setReadonly(false)
    Main->>CC: setReadonly(false)
    Main->>Main: recomputeCourseStudentCounts()
```
