# Course Assistant · 课程学习助手

用于学习通、智慧树和北工大课程网页的 Codex Skill。可以查看当前章节和页面进度、提取可见习题、记录本地断点，并在媒体正常结束后协助切换到下一节。

**验证范围**　仓库提供逐章状态和嵌套题选项的浏览器回归测试。真实登录后的三平台兼容性仍待验证。页面改版、跨域框架或自定义播放器可能影响识别。学时以平台记录为准。

## 安装

在 PowerShell 中运行以下命令。若已安装同名 Skill，请先检查原目录，避免覆盖本地修改。

~~~powershell
git clone https://github.com/Mua0131/course-assistant.git "$HOME/.codex/skills/course-assistant"
~~~

重新打开 Codex 对话，输入「用 $course-assistant 查看当前课程还有哪些章节未完成」。普通浏览器操作需要可用的浏览器连接工具。BJUT 专用 MCP 为可选组件，仓库未包含该服务或扩展。

## 命令行

需要 Node.js 22.4+ 和已开启本机 CDP 调试的 Edge 或 Chrome，无需安装 npm 包。仅在可信设备上使用独立调试配置，勿将调试端口暴露到外网。普通登录窗口不一定有调试端口。

~~~powershell
$c = "$HOME/.codex/skills/course-assistant/scripts/course.mjs"
$p = 9222  # 改为实际端口
node $c $p list
$tab = '替换为上一步返回的标签 ID'
node $c $p scan $tab
node $c $p questions $tab
node $c $p status $tab
~~~

| 命令 | 行为 |
| --- | --- |
| list / scan | 列出支持的课程标签，或读取指定页面的目录、逐章状态和可见总进度 |
| questions / status | 提取可见题目，或检查播放器与暂停原因 |
| play / next | 启动前台媒体，或在播放结束且入口唯一时点击一次下一节 |
| save / recall | 在标签 ID 后加课程别名，保存或查看本地断点 |

`scan` 的 `chapterDetails` 按目录顺序保留同名章节，最多显示 40 条。`chapterTotal` 是当前页可见条目数。`completed` 表示已完成，`incomplete` 表示明确未完成，`unknown` 表示缺少明确标记或标记互相冲突。原有的 `chapters` 仍返回去重后的章节名。

连续播放由当前 Codex 对话逐步执行。命令行不会常驻，也不会自动提交答案。遇到登录、身份核验或弹题时请先处理页面提示。

断点保存在用户主目录下的 `.codex/course-assistant/progress/`。同一平台的相同课程别名会覆盖之前的记录。请勿将真实题目、账号信息、调试日志或个人进度提交到仓库。

## 回归测试

在仓库根目录运行以下命令。将路径改为本机的 Chrome 或 Edge 可执行文件。测试使用临时浏览器配置和回环地址上的模拟课程页，无需登录。

~~~powershell
$env:COURSE_TEST_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --test tests/course.test.mjs
~~~
