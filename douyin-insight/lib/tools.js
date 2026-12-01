/** Agent tools over the shared DouyinService. */

const TEXT = value => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
const OUTPUT = { type: 'object', additionalProperties: true }

/** Wrap one tool implementation with the registry's required output declaration. */
function defineTool(definition) {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    output: { schema: OUTPUT, render: (_args, value) => TEXT(value) },
    execute: definition.execute,
  }
}

const TARGET_PROPERTY = {
  type: 'string',
  description: '抖音视频链接（www.douyin.com/video/... 或分享链接）或纯数字 aweme_id',
}

/** @param {{ service: import('./service.js').DouyinService }} options - dependencies. */
export function createTools({ service }) {
  return [
    defineTool({
      name: 'douyin_search',
      description: '按关键词搜索抖音视频，默认补全播放量，返回视频链接、播放/点赞/评论/收藏/转发数据。可按最多点赞或最新发布筛选，最多 1000 条（按每页 10 条换算）；播放量自动补全会逐条调用详情接口，较慢且消耗额度。结果同时写入本地搜索历史。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['keyword'],
        properties: {
          keyword: { type: 'string', description: '搜索关键词' },
          count: { type: 'integer', description: '抓取条数，1-1000，默认 50（按每页 10 条换算）' },
          sortType: { type: 'string', enum: ['0', '1', '2'], description: '0 综合，1 最多点赞，2 最新发布' },
          publishTime: { type: 'string', enum: ['0', '1', '7', '180'], description: '发布时间筛选：0 不限，1 最近一天，7 最近一周，180 最近半年' },
          enrich: { type: 'boolean', description: '是否逐条补全播放量，默认 true' },
          withComments: { type: 'boolean', description: '是否为每条结果抓取主评论与子评论，默认 false（较慢、消耗额度）' },
          maxCommentsPerVideo: { type: 'integer', description: 'withComments 时每条视频最多抓取的主评论数，1-10，默认 3' },
          withProfiles: { type: 'boolean', description: '是否同时采集每条结果作者的达人主页数据（粉丝、作品数、总获赞、关注数、简介、主页链接），默认 false；按 sec_uid 去重并复用 30 分钟缓存，需要配置博主数据 Key' },
        },
      },
      async execute(args) {
        return service.search(args)
      },
    }),
    defineTool({
      name: 'douyin_video',
      description: '读取单条抖音视频的实时数据（播放、点赞、评论、收藏、转发、作者粉丝数）与已有的 T+n 小时采样曲线、互动率、增速信号。传入链接或 aweme_id。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['target'],
        properties: {
          target: TARGET_PROPERTY,
          capture: { type: 'boolean', description: '是否先抓取一次新采样再返回，默认 false' },
          withComments: { type: 'boolean', description: '是否同时采集主评论与子评论，默认 false' },
          withProfiles: { type: 'boolean', description: '是否同时读取作者的达人主页数据，默认 false（需要配置博主数据 Key）' },
        },
      },
      async execute(args) {
        return service.video(args.target, {
          capture: args.capture === true,
          withComments: args.withComments === true,
          maxComments: 3,
          withProfiles: args.withProfiles === true,
        })
      },
    }),
    defineTool({
      name: 'douyin_comments',
      description: '抓取视频主评论与子评论（含点赞数、子评论数、用户昵称、IP 属地）。默认同时抓每个主评论的第一页子评论；full=true 时翻页采集全部主评与子评。结果写入本地评论库。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['target'],
        properties: {
          target: TARGET_PROPERTY,
          pages: { type: 'integer', description: '主评论页数，1-5，默认 1' },
          maxComments: { type: 'integer', description: '最多主评论条数，1-50，默认 20' },
          includeReplies: { type: 'boolean', description: '是否抓取子评论，默认 true' },
          full: { type: 'boolean', description: '是否翻页采集全部主评与子评（保护上限：每视频主评 2000、子评 2000），默认 false' },
        },
      },
      async execute(args) {
        return service.comments(args.target, {
          pages: args.pages,
          maxComments: args.maxComments,
          includeReplies: args.includeReplies !== false,
          full: args.full === true,
        })
      },
    }),
    defineTool({
      name: 'douyin_monitor',
      description: '监控与拆解：add 把视频加入 T+n 天监控（默认 T+7），schedule 自定义总天数与其中按小时采集的天数，remove 移除，list 列出监控，pause/resume 暂停或恢复，trend 读取曲线与爆款信号，report 输出爆款拆解，collect 立即采样一次，export 导出 CSV，status 查看插件状态。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['add', 'remove', 'list', 'pause', 'resume', 'schedule', 'trend', 'collect', 'export', 'status', 'report'] },
          target: TARGET_PROPERTY,
          days: { type: 'number', description: 'add/schedule 时的总监控天数，1-30，默认取插件设置（7）' },
          hourlyDays: { type: 'number', description: 'add/schedule 时按小时采集的天数，0-总天数；剩余天数按天采集' },
          intervalMinutes: { type: 'number', description: 'add/schedule 时小时段的采集间隔，5-1440 分钟，默认 60' },
          note: { type: 'string', description: 'add 时的备注' },
          type: { type: 'string', enum: ['snapshots', 'comments'], description: 'export 的内容，默认 snapshots' },
          maxComments: { type: 'integer', description: 'report 时抓取的主评论数，1-20，默认 10' },
        },
      },
      async execute(args) {
        const action = String(args.action)
        const target = args.target
        switch (action) {
          case 'add':
            if (target === undefined) throw new Error('add 需要 target')
            return service.addWatch(target, { days: args.days, hourlyDays: args.hourlyDays, intervalMinutes: args.intervalMinutes, note: args.note })
          case 'remove':
            if (target === undefined) throw new Error('remove 需要 target')
            return service.removeWatch(target)
          case 'pause':
            if (target === undefined) throw new Error('pause 需要 target')
            return service.setWatchActive(target, false)
          case 'resume':
            if (target === undefined) throw new Error('resume 需要 target')
            return service.setWatchActive(target, true)
          case 'schedule':
            if (target === undefined) throw new Error('schedule 需要 target')
            return service.setWatchSchedule(target, { days: args.days, hourlyDays: args.hourlyDays, intervalMinutes: args.intervalMinutes })
          case 'list':
            return { watches: service.listWatches() }
          case 'trend':
            if (target === undefined) throw new Error('trend 需要 target')
            return service.video(target)
          case 'collect':
            if (target === undefined) throw new Error('collect 需要 target')
            return service.collect(target, { source: 'manual', force: true })
          case 'export':
            if (target === undefined) throw new Error('export 需要 target')
            return args.type === 'comments'
              ? service.exportCommentsCsv(target)
              : service.exportSnapshotsCsv(target)
          case 'report':
            if (target === undefined) throw new Error('report 需要 target')
            return service.report(target, { maxComments: args.maxComments })
          case 'status':
            return service.status()
          default:
            throw new Error(`未知 action: ${action}`)
        }
      },
    }),
  ]
}
