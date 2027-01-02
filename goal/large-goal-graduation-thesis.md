---
url: /notopia/goal/large-goal-graduation-thesis.md
---
# Large goal for graduation thesis

This is planned on 2027-01-02

> \[!NOTE]
> This is a snapshot from google keep note of members. This might be changed in the future

> \[!IMPORTANT]
> This won't include TODO in root README, which is not needed anymore

## Ideas

1. Should design to have the note / folder path also. The UI can have breadcum, click on folder breadcrum also shows relative notes

2. Design the sidebar can be collapse (totally, only button on the corner to show), or expand floating on hover, or expand all. The workflow can be oriented by search files

3. Search box (meilisearch), can enter new folder/note path to ctrl enter to create new

4. Add ctrl k hint at somewhere

5. Server Sent Event should be scoped as a browser session, not user

6. AI tool can inject? image video, that relates to rustfs

7. How to cleanup objects in rustfs if there aren't anymore? Have a button to prune or what?

8. Template with images -> Clone it to be each object S3

9. AI can select agents (write, read only) (model?)

10. Workspace using subpath (proxy) - golang?

11. AI quota 5h 7d, holiday reset slots

12. quota paid based on token, not per request

13. allow passing file, image, video,... to AI assistant

14. nowadays, current AI usage is persisted in redis, though redis has such mechanics of snapshot or append-only file(ADP and ....) in deployment, we should need to find a way to persist in database, and need to sync between them

15. switch accounts, na.... . It definitely needs a huge design and perharps a refactor

16. document? refactor for instance's scalable

17. Ads slot (we need money), do like phimmoi.net, course website

18. Allow agent to fetch via mcp, and tail /follow the note on each fetch with last token (compare snapshot yjs?)

19. refactor -> standalize such bridge, create a protocol between client tool and AI call for execution

20. A note have metadata of tags, like obsidian properties / markdown frontmatter. And be able to suggest for existing based on properties values

21. accept/reject the invitation to a workspace

22. using workflow-vercel for orchestrate the AI flow much more confidential and structural

23. Blocknote have a new versioning (https://github.com/TypeCellOS/BlockNote/tree/main/examples/07-collaboration/13-versioning-yjs14, we have other examples in the source code of blocknote also)

24. Blocknote 0.58.0 fixed the undo redo while collaboration

25. Blocknote comments https://www.blocknotejs.org/docs/features/collaboration/comments

26. Blocknote collab, codeblock, latex

27. AI: having tools to create, get, fetch, bulk working, search, tools to manage workspace (member, see price)

28. AI model which can generate images video can upload to S3

29. Backend design: anything should / can be dynamic like configurations, should be able to config via ENV variable, and yaml + json config destination read (prefer using existing framework solution, library)

30. Blocknote assistant (AI) use another user in the collaborator name like "User A - Assistant (model name)" (be careful with authentication for user in blocknote)

31. User have own settings in global, and workspace scope

32. Page navigation (togglable user setting, persist in db) with notion style

33. Security, authenticate user accross server sent event, rest api, ai sdk, hocuspocus

34. Custom keymap for everything (ctrl p to open quickbar options, search accross workspace pages). Possible to scope keymap to user global and workspace scoped - override global)

35. Fast consolidated search + create. Ctrl enter to create new note with exact name, support `/` to nested inside folder(s)

36. Kubernetes compliant to probe health, live, ready (checking dependencies), startup

37. AI exa / tavily search (guard with plan)

38. Opening the note should auto focus in the tree, expand the folder it is inside if needed

39. Multi account support / can we integrate it with OIDC?

40. Change already fonts and allow custom font

41. Redesign billing domain, support trial, end of period stop, or refund immediately

42. Refactor export function

43. Trash files / folders follow google drive
    ——

44. Server only, client only nextjs env

***

———————

Requirement technical

1. Use domain event patterns, design for "origin id", should support tracing, otlp
