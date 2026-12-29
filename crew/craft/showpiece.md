# Craft for a showpiece

Only when the plan says `LOOK: showpiece`: something people meet once and should stop for (a front page, a launch, a gift, a game). Never for a tool that is used every day. Read `screens.md` first; its states, words and first view hold here too.

## 1. One thing, and it is the subject itself
Not decoration beside the subject: the subject, large, alive, in the hand. A person turns it, opens it, shakes it, plays it, takes it apart. Write down in one sentence what somebody would tell a friend about it ("you can ..."). If that sentence needs the word "beautiful", there is no idea yet.

It behaves as it does in life: weight, a spring, friction, something that goes on for a moment after the hand lets go. Sound only after a touch, and it can be turned off.

A thing alone is a product; a thing in somebody's life is a story. Show the trace of a person: whose it is, what for, a moment just before or after. An example you made up is said to be one. The first touch, anywhere near the thing, changes something large at once. If the thing opens, plays or turns, that is the high point: give it time, and let something come out of it.

## 2. Material: where the richness comes from
Flat shapes look like flat shapes. In this order:
1. Real pictures or recordings the ticket holds.
2. Made in code: three.js with physical materials (metalness, roughness, clearcoat, transmission), an environment to reflect, textures drawn on a canvas (grain, brushed metal, wood, paper, dust), many small true details: screws, seams, wear, bevels. An edge with no bevel looks like a toy. Metal is what it mirrors: give it a room with a bright window and dark corners, or it is orange plastic. Grain turns at every joint and is fine for the size of the thing; one stretched pattern on all sides gives it away. What is made by hand is a little uneven and worn where hands go.
3. Free pictures, textures and models under CC0, named with address and licence: say in your return message which you need.
Nothing is made up that somebody could take for real: people, reviews, prizes, clients.

## 3. Light and space
The brightest light falls on the one thing that matters, and the same light and shadow run over the thing and its ground: two lights make two pictures. The ground has the same perspective as the thing.
The light may be worked out beforehand, as slowly as it needs: write a small program that traces it (soft shadow, dark corners, colour thrown from one surface onto the next), save it as a picture, and lay it on the scene. Moving parts stay live.
One main light from a clear side, a weak one against it, a thin edge of light behind. The thing stands on something: a tight dark line where they touch, then a soft shadow. Not everything is equally sharp and equally loud: one place is, the rest falls back. Tone mapping on. The background takes its colour from the thing or its place, never plain black because it is easy. Near, middle and far are three layers. Type at poster size may stand behind the thing and be covered by it.

## 4. Movement
One entrance, under two seconds, that ends in the first view with everything readable. Then stillness that breathes a little, until a hand comes. Scrolling moves one thing through one story; it never takes the scroll away. Everything follows the hand at once and settles with a spring; nothing starts or stops dead.

Scrolling is a hand as well: it winds, turns, opens or empties the thing, forward and back, and the thing stays with the reader to the last screen. It is never scrolled away for a flat page of text.

## 5. Words and controls belong to the same world
A crafted thing with ordinary web parts laid over it is half made. Headline, buttons, choices, price and contact get the same care: their shape, edge, surface and movement come from the thing's world (what would a label, a switch, a price tag be there?), and they still look like what they are and work as real text and real buttons.
- Every control has its own small answer to near, press, done and undone, that belongs to the thing. Same family, not the same effect on all.
- Type is set, not poured: sizes clearly apart, line breaks chosen, nothing small lying on a busy place.
- The end of the page is a scene of its own: the one act, large. The footer, contact and small print come after it in their own quiet place, never squeezed into the thing's screen.
- Colour: try three different palettes from the subject on the first view, look at them side by side, and choose with a reason in `design.md`. The first one that came is rarely it. Notice what mood it gives: an evening, a workshop, a cold hall.

## 6. The floor
60 pictures a second on an ordinary laptop: pixel ratio 2 at most, shadows and effects only as many as that allows, nothing drawn while the page is hidden. Real text, not text in the picture. Works by keyboard and on a phone at 390 px. With "reduced motion", or without 3D, a still that is good by itself.

## 7. The polish: looks alone
When it works, stop adding. Then up to four rounds:
1. Film it: `node {{house}}/crew/film.mjs <page> <picture.png> desktop "drag=40,50>70,45" scroll=900` and the same for `phone`; `close=<step>` shows how one movement begins and ends. Film one page at a time: two at once make each other stutter. Open the sheet with Read. Take large stills with `look.mjs`.
2. If `looks.md` lies in the ticket folder, somebody who has never seen the work wrote it: that comes first, deepest first, even where it means making a part anew. You have looked at your page too long to see it.
   Then be the harshest art director you can think of. Write the five worst things in `steps.md`, worst first: a dead edge, a cheap material, text that touches, a jump, an empty corner, a colour nobody chose, a hitch.
3. Mend those, worst first. Not by adding: most are mended by taking away, aligning, or making one thing right.
4. Film again and lay old and new side by side. The new one stays only where it is clearly better.
Done when a round finds nothing a stranger would notice, or after four. Say honestly what is still weakest.
