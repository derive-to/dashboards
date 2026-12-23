---- MODULE Document ----
(***************************************************************************)
(* The dashboard document under edits: a model of the command reducer in  *)
(* packages/core/src/document/reduce.ts. Widgets, the layout of the main  *)
(* tab, what an app keeps about each widget (ext.<app>.widgets), the lock  *)
(* and the title. A refused command leaves the document as it was. Checked as a state machine: any sequence of any commands.      *)
(***************************************************************************)
EXTENDS Integers, Sequences

CONSTANTS WidgetIds, LockIds, Titles

Remove(s, x) == SelectSeq(s, LAMBDA y : y /= x)
Contains(s, x) == \E i \in 1..Len(s) : s[i] = x

\* A command: [type, id, title], with the fields a type does not read left empty.
Cmd(type, id, title) == [type |-> type, id |-> id, title |-> title]

Commands ==
    {Cmd(t, w, "") : t \in {"widget.add", "widget.remove", "tab.arrange", "ext.set"}, w \in WidgetIds}
    \cup {Cmd(t, l, "") : t \in {"lock.set", "lock.remove"}, l \in LockIds}
    \cup {Cmd("meta.set", "", t) : t \in Titles}

IsLockCommand(c) == c.type \in {"lock.set", "lock.remove"}

Empty == [widgets |-> <<>>, layout |-> <<>>, notes |-> <<>>, lock |-> <<>>, title |-> "Untitled"]

\* Whether a command is refused on d.
Refused(d, c) ==
    CASE c.type = "widget.add" -> Contains(d.widgets, c.id)
      [] c.type = "widget.remove" -> ~Contains(d.widgets, c.id)
      [] c.type \in {"lock.set", "tab.arrange", "ext.set"} -> FALSE
      [] c.type = "lock.remove" -> ~Contains(d.lock, c.id)
      [] c.type = "meta.set" -> c.title = ""

\* The document after c; a refused command changes nothing.
Apply(d, c) ==
    IF Refused(d, c) THEN d
    ELSE CASE c.type = "widget.add" ->
                [d EXCEPT !.widgets = Append(@, c.id), !.layout = Append(@, c.id)]
           [] c.type = "widget.remove" ->
                [d EXCEPT !.widgets = Remove(@, c.id), !.layout = Remove(@, c.id),
                          !.notes = Remove(@, c.id)]
           \* Placing a widget first on the tab; one that is not there any more is left out.
           [] c.type = "tab.arrange" ->
                IF Contains(d.widgets, c.id) THEN [d EXCEPT !.layout = <<c.id>> \o Remove(@, c.id)] ELSE d
           \* What an app keeps about a widget; nothing is kept about one that is not there.
           [] c.type = "ext.set" ->
                IF Contains(d.widgets, c.id) /\ ~Contains(d.notes, c.id)
                THEN [d EXCEPT !.notes = Append(@, c.id)] ELSE d
           [] c.type = "lock.set" ->
                [d EXCEPT !.lock = IF Contains(@, c.id) THEN @ ELSE Append(@, c.id)]
           [] c.type = "lock.remove" -> [d EXCEPT !.lock = Remove(@, c.id)]
           [] c.type = "meta.set" -> [d EXCEPT !.title = c.title]

\* The document after a sequence of commands, and how many were refused.
RECURSIVE RunFrom(_, _, _)
RunFrom(d, n, cs) ==
    IF cs = <<>> THEN <<d, n>>
    ELSE RunFrom(Apply(d, Head(cs)), IF Refused(d, Head(cs)) THEN n + 1 ELSE n, Tail(cs))
Run(cs) == RunFrom(Empty, 0, cs)

(***************************************************************************)
(* The state machine: any command, any number of times.                   *)
(***************************************************************************)
VARIABLES doc, last

Init == doc = Empty /\ last = Cmd("none", "", "")
Next == \E c \in Commands : doc' = Apply(doc, c) /\ last' = c
Spec == Init /\ [][Next]_<<doc, last>>

TypeOK == /\ \A i \in 1..Len(doc.widgets) : doc.widgets[i] \in WidgetIds
          /\ \A i \in 1..Len(doc.lock) : doc.lock[i] \in LockIds

\* NO DANGLING LAYOUT: every layout item names a widget.
LayoutWithinWidgets == \A i \in 1..Len(doc.layout) : Contains(doc.widgets, doc.layout[i])

\* NOTHING IS KEPT ABOUT A WIDGET THAT IS GONE: a new one with its id never finds the old one's data.
NotesWithinWidgets == \A i \in 1..Len(doc.notes) : Contains(doc.widgets, doc.notes[i])

\* EACH WIDGET STANDS ONCE ON THE TAB.
LayoutDistinct == \A i, j \in 1..Len(doc.layout) : i /= j => doc.layout[i] /= doc.layout[j]

\* NO DUPLICATE WIDGETS: widget ids stay distinct.
WidgetsDistinct == \A i, j \in 1..Len(doc.widgets) : i /= j => doc.widgets[i] /= doc.widgets[j]

\* ONLY LOCK COMMANDS TOUCH THE LOCK, so an editor without manage can make every other edit.
LockKept == [][~IsLockCommand(last') => doc'.lock = doc.lock]_<<doc, last>>

\* A REFUSED COMMAND CHANGES NOTHING.
RefusedIsUnchanged == [][Refused(doc, last') => doc' = doc]_<<doc, last>>
====
