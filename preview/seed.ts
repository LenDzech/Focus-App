// Sample data for the browser preview: a networking student's first two weeks with Focus.
const mc = (prompt: string, options: string[], answer: number, explanation: string, source: string) => ({ type: 'mc', prompt, options, answer, explanation, source });
const sa = (prompt: string, answers: string[], explanation: string, source: string) => ({ type: 'short', prompt, answers, explanation, source });

export const QUESTIONS = [
  mc('Which OSPF area must every other area connect to?', ['Area 0 (the backbone)', 'Area 1', 'Any stub area', 'The area with the lowest router ID'], 0, 'All inter-area traffic passes through area 0, the backbone.', 'ospf-notes.md §1'),
  mc('What does an OSPF ABR do?', ['Connects one or more areas to the backbone', 'Redistributes BGP routes', 'Elects the DR on every segment', 'Floods type 5 LSAs only'], 0, 'An area border router sits in area 0 and at least one other area.', 'ospf-notes.md §1'),
  mc('Which LSA type does a router use to describe its own links inside an area?', ['Type 1 (router LSA)', 'Type 2 (network LSA)', 'Type 3 (summary LSA)', 'Type 5 (external LSA)'], 0, 'Every OSPF router originates a type 1 LSA for its area.', 'ospf-notes.md §2'),
  mc('Who originates a type 2 network LSA?', ['The DR on a multi-access segment', 'Every ABR', 'The ASBR', 'Any router with a loopback'], 0, 'Only the designated router describes the shared segment.', 'ospf-notes.md §2'),
  mc('What is the default OSPF hello interval on Ethernet?', ['10 seconds', '5 seconds', '30 seconds', '40 seconds'], 0, 'Hello 10 s, dead 40 s on broadcast networks.', 'ospf-notes.md §3'),
  mc('What must match for two OSPF routers to become neighbours?', ['Area ID, hello/dead timers, subnet and authentication', 'Router ID and priority', 'Interface bandwidth', 'Process ID'], 0, 'The process ID is local; the listed fields must match.', 'ospf-notes.md §3'),
  mc('How is the OSPF DR chosen first?', ['Highest interface priority', 'Lowest router ID', 'Lowest IP address', 'First router to boot, always'], 0, 'Highest priority wins; router ID breaks a tie.', 'ospf-notes.md §3'),
  mc('What does a priority of 0 mean on an OSPF interface?', ['The router can never become DR or BDR there', 'The router is always DR', 'OSPF is disabled on the interface', 'Hellos are not sent'], 0, 'Priority 0 removes the router from the election.', 'ospf-notes.md §3'),
  mc('Which area type blocks type 5 LSAs but still allows type 3?', ['Stub area', 'Totally stubby area', 'Backbone area', 'Transit area'], 0, 'A stub area blocks externals; a totally stubby area also blocks most type 3s.', 'ospf-notes.md §4'),
  mc('What does an NSSA allow that a normal stub area does not?', ['An ASBR inside the area (type 7 LSAs)', 'Virtual links', 'More than one ABR', 'IPv6 routes'], 0, 'NSSAs carry external routes as type 7 LSAs.', 'ospf-notes.md §4'),
  mc('OSPF cost with the default reference bandwidth on a 100 Mb/s link is…', ['1', '10', '100', '1000'], 0, '100 Mb/s reference / 100 Mb/s = 1.', 'ospf-notes.md §5'),
  mc('Why change the OSPF reference bandwidth?', ['So fast links (1 Gb/s and up) get different costs', 'To speed up convergence', 'To change the hello timer', 'To allow unequal-cost load sharing'], 0, 'With the default, every link of 100 Mb/s or faster costs 1.', 'ospf-notes.md §5'),
  mc('How many usable hosts are there in a /26?', ['62', '64', '30', '126'], 0, '2^6 − 2 = 62.', 'Topic: subnetting'),
  mc('What is the subnet mask of a /27?', ['255.255.255.224', '255.255.255.192', '255.255.255.240', '255.255.255.128'], 0, '/27 leaves 5 host bits: 256 − 32 = 224.', 'Topic: subnetting'),
  mc('Which address is the broadcast of 10.1.1.64/26?', ['10.1.1.127', '10.1.1.63', '10.1.1.128', '10.1.1.255'], 0, 'The /26 block runs 64–127.', 'Topic: subnetting'),
  mc('Which range is private (RFC 1918)?', ['172.16.0.0/12', '172.32.0.0/12', '169.254.0.0/16', '100.64.0.0/10'], 0, '172.16.0.0–172.31.255.255 is private; 169.254/16 is link-local.', 'Topic: subnetting'),
  mc('Which command shows OSPF neighbours on a Cisco router?', ['show ip ospf neighbor', 'show ip route ospf', 'show ospf database', 'debug ip ospf hello'], 0, 'It lists each neighbour with its state and dead timer.', 'ospf-notes.md §6'),
  mc('A neighbour stuck in EXSTART/EXCHANGE usually means…', ['An MTU mismatch', 'A wrong area ID', 'Mismatched hello timers', 'A duplicate router ID always'], 0, 'DBD packets fail when the MTUs differ.', 'ospf-notes.md §6'),
  mc('Which state means OSPF neighbours are fully synchronised?', ['FULL', '2-WAY', 'LOADING', 'INIT'], 0, 'FULL: the link-state databases match.', 'ospf-notes.md §6'),
  mc('Between two DROTHERs on the same segment, the normal steady state is…', ['2-WAY', 'FULL', 'EXSTART', 'DOWN'], 0, 'DROTHERs only go FULL with the DR and BDR.', 'ospf-notes.md §6'),
  mc('What does "passive-interface" do in OSPF?', ['Stops hellos on the interface but still advertises its network', 'Removes the network from OSPF', 'Makes the interface a stub area', 'Sets the cost to 0'], 0, 'Useful on LAN interfaces facing hosts.', 'ospf-notes.md §7'),
  mc('Which multicast address do all OSPF routers listen on?', ['224.0.0.5', '224.0.0.6', '224.0.0.9', '224.0.0.10'], 0, '224.0.0.6 is for the DR and BDR only.', 'ospf-notes.md §2'),
  mc('What is the administrative distance of OSPF on Cisco?', ['110', '90', '120', '20'], 0, 'EIGRP internal is 90, RIP 120, eBGP 20.', 'ospf-notes.md §5'),
  mc('Which wildcard mask matches exactly the 192.168.5.0/24 network?', ['0.0.0.255', '255.255.255.0', '0.0.255.255', '0.0.0.0'], 0, 'A wildcard is the inverse of the mask.', 'ospf-notes.md §7'),
  sa('Name the OSPF area number of the backbone.', ['0', 'area 0', '0.0.0.0'], 'The backbone is area 0 (0.0.0.0).', 'ospf-notes.md §1'),
  sa('How many /27 subnets fit in one /24?', ['8', 'eight'], '2^(27−24) = 8.', 'Topic: subnetting'),
  sa('What is the network address of 192.168.10.77/26?', ['192.168.10.64'], 'Blocks of 64: 0, 64, 128, 192.', 'Topic: subnetting'),
  sa('Which LSA type carries routes redistributed into OSPF (outside NSSAs)?', ['5', 'type 5'], 'External routes are type 5 LSAs.', 'ospf-notes.md §2'),
  sa('What is the default OSPF dead interval on Ethernet, in seconds?', ['40'], 'Four times the 10-second hello.', 'ospf-notes.md §3'),
  sa('Which OSPF router type connects to an external routing domain? (abbreviation)', ['ASBR'], 'Autonomous system boundary router.', 'ospf-notes.md §4'),
];

export const NOTES_MD = `# OSPF notes (week 3)

## 1. Areas
Every area connects to area 0, the backbone. An ABR sits in area 0 and at least one other area.

## 2. LSA types
Type 1 router LSA, type 2 network LSA (from the DR), type 3 summary (from ABRs), type 5 external (from an ASBR), type 7 inside an NSSA.
All OSPF routers listen on 224.0.0.5; the DR and BDR also listen on 224.0.0.6.

## 3. Neighbours and the DR
Hello 10 s and dead 40 s on Ethernet. Area, timers, subnet and authentication must match.
Highest priority becomes DR, then highest router ID. Priority 0 never becomes DR.

## 4. Special areas
Stub blocks type 5. Totally stubby also blocks type 3 (except a default route). NSSA allows an ASBR with type 7 LSAs.

## 5. Cost
Cost = reference bandwidth / interface bandwidth. Default reference is 100 Mb/s, so raise it on gigabit networks. Administrative distance 110.

## 6. Troubleshooting
show ip ospf neighbor. Stuck in EXSTART usually means an MTU mismatch. DROTHERs stay 2-WAY with each other.

## 7. Configuration
network 192.168.5.0 0.0.0.255 area 0. passive-interface on host-facing ports.
`;

export const CHALLENGES = [
  { kind: 'code', title: 'Usable hosts per prefix', prompt: 'Write a JavaScript function usableHosts(prefix) that returns the number of usable host addresses in an IPv4 subnet with that prefix length (for 1 to 30). Example: usableHosts(24) is 254.', language: 'javascript', fn: 'usableHosts', starter: 'function usableHosts(prefix) {\n  // your code\n}\n', cases: [{ args: [24], expected: 254 }, { args: [26], expected: 62 }, { args: [30], expected: 2, hidden: true }], source: 'Topic: subnetting' },
  { kind: 'networking', title: 'Find the network address', prompt: 'A host has the address 172.16.45.200/20. What is the network address of its subnet? Answer with the dotted address only.', answers: ['172.16.32.0'], source: 'Topic: subnetting' },
  { kind: 'math', title: 'Subnets from a /22', prompt: 'You split 10.20.0.0/22 into /26 subnets. How many /26 subnets do you get? Answer with a number.', answers: ['16', 'sixteen'], source: 'Topic: subnetting' },
  { kind: 'networking', title: 'Elect the DR', prompt: 'Three routers share an Ethernet segment. R1 priority 1, router ID 3.3.3.3. R2 priority 10, router ID 1.1.1.1. R3 priority 10, router ID 2.2.2.2. All start at the same time. Which router becomes the DR? Answer R1, R2 or R3.', answers: ['R3'], source: 'ospf-notes.md §3' },
];

/** Completed sessions over the last two weeks, so the charts, streak and calendar have something to show. */
export function pastSessions(now: number) {
  const day = 86_400_000, out: any[] = []; const plan = [[50, 25], [50], [25, 25, 50], [], [50, 50], [25], [50, 25], [90], [], [50, 25], [25, 25], [50], [50, 25, 25], [25]];
  plan.forEach((mins, i) => { const base = new Date(now - (plan.length - i) * day); base.setHours(9, 30, 0, 0);
    mins.forEach((m, k) => { const start = base.getTime() + k * 95 * 60_000; out.push({ id: `seed-${i}-${k}`, startedAt: start, endedAt: start + m * 60_000, plannedMs: m * 60_000, actualMs: m * 60_000, outcome: 'completed' }); }); });
  const s = new Date(now - 3 * day); s.setHours(15, 0, 0, 0); out.push({ id: 'seed-stop', startedAt: s.getTime(), endedAt: s.getTime() + 12 * 60_000, plannedMs: 50 * 60_000, actualMs: 12 * 60_000, outcome: 'stopped' });
  const t = now - 3 * 3_600_000; out.push({ id: 'seed-today', startedAt: t, endedAt: t + 50 * 60_000, plannedMs: 50 * 60_000, actualMs: 50 * 60_000, outcome: 'completed' });
  return out.sort((a, b) => a.startedAt - b.startedAt);
}
