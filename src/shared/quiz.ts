// The surprise quiz. The first answer is the right one; the game mixes the order.
export const QUIZ: Array<{ q: string; a: [string, string, string] }> = [
  { q: "What does CPU stand for?", a: ["Central Processing Unit", "Chai Per Unit", "Copy Paste Unlimited"] },
  { q: "Binary search on a sorted list takes", a: ["O(log n)", "O(n)", "O(no)"] },
  { q: "The last index of a C++ array of 5 items is", a: ["4", "5", "Segmentation fault"] },
  { q: "Last in, first out. What is it?", a: ["A stack", "A queue", "The point bus at 5 PM"] },
  { q: "2 to the power 10 is", a: ["1024", "1000", "20"] },
  { q: "Which one sorts fastest on average?", a: ["Quick sort", "Bubble sort", "Doing it tomorrow"] },
  { q: "What does a null pointer point to?", a: ["Nothing", "Everything", "Your GPA"] },
  { q: "Which gate gives 1 only when both inputs are 1?", a: ["AND", "OR", "Main gate"] },
  { q: "HTTPS normally uses port", a: ["443", "80", "The parking lot"] },
  { q: "How many bits are in an IPv4 address?", a: ["32", "64", "Ask the lab attendant"] },
  { q: "In SQL, SELECT is for", a: ["Reading rows", "Deleting rows", "Choosing a seat at the back"] },
  { q: "git push does what?", a: ["Sends your commits to the server", "Deletes your commits", "Opens a door"] },
  { q: "A function that calls itself is", a: ["Recursive", "Lonely", "Compiled"] },
  { q: "What is 1 + 1 in binary?", a: ["10", "11", "2"] },
];
export const QUIZ_EVERY_MS = 100000;
export const QUIZ_MS = 10000;
export const QUIZ_GPA = 0.1;
/** A quiz can bring you this close to 4.0; the last marks you have to fight for. */
export const QUIZ_CAP = 3.95;
