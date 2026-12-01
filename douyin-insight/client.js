/**
 * Browser half: the「抖音洞察」panel with keyword fetch, link fetch, batch
 * comment collection, and settings. It talks to the Host half through the
 * same-origin route `/plugins/douyin-insight/api`.
 */

window.__ModuleLoader__.load({
  id: 'dsh-plugin-douyin-insight',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    // Modal mount point. The panel can sit inside a transformed ancestor, where a
    // position:fixed overlay is clipped, so prefer a body portal when ReactDOM is
    // on the platform module table; fall back to an in-tree overlay otherwise.
    let createPortal = null
    try {
      const ReactDOM = require('react-dom')
      if (typeof ReactDOM.createPortal === 'function') createPortal = ReactDOM.createPortal
    } catch { createPortal = null }

    const NS = 'douyin-insight'
    const API = '/plugins/douyin-insight/api'

    const zh = {
      nav: '抖音洞察',
      title: '抖音洞察',
      subtitle: '关键词取数 · 链接取数 · 评论批量采集',
      tabKeyword: '关键词取数',
      tabLink: '链接取数',
      tabComments: '评论采集',
      tabSettings: '设置',

      keyword: '关键词',
      searchPlaceholder: '输入关键词，例如：猫咪、AI 教程、开店',
      sort: '排序',
      sortGeneral: '综合',
      sortLikes: '最多点赞',
      sortLatest: '最新发布',
      publish: '发布时间',
      publishAll: '不限',
      publishDay: '最近一天',
      publishWeek: '最近一周',
      publishHalfYear: '最近半年',
      count: '条数（最多 1000，每 10 条一页）',
      search: '开始搜索',
      searching: '正在搜索…',
      searchHint: '自动补全播放量；条数越多，补全详情的调用次数越多。1000 条约需 1000 次详情调用，耗时较长。',
      withFullComments: '同时采集全量评论',
      fullCommentsHint: '全量评论会逐条翻页采集主评和子评，视频多时会非常慢并大量消耗评论额度；可随时停止。保护上限：每个视频约 2000 条主评、2000 条子评。',
      withProfiles: '同时采集达人主页数据',
      profilesHint: '为每条结果的作者读一次主页（粉丝、作品数、总获赞、关注数、简介）。同一达人只调用一次，30 分钟内重复使用本地缓存；达人越多，博主数据调用次数越多（上限 1000 位）。',
      profilesNeedKey: '还没配置博主数据 Key：达人主页数据会被网关拒绝，请先到「设置」里填写。',
      profilesProgress: '达人数据 {done}/{total}',
      profilesDone: '达人主页数据采集完成',
      profilesFailed: '达人数据采集失败',
      stopProfiles: '停止达人采集',
      collectingProfiles: '正在采集达人数据…',
      stoppedProfiles: '已停止达人采集',
      profilesEmpty: '没有采集到达人数据。',
      profileCardTitle: '达人主页',
      profileWorks: '作品',
      profileFavorited: '总获赞',
      profileFollowing: '关注',
      profileHandle: '抖音号',
      profileBio: '简介',
      profileRegion: '地区',
      profileHome: '打开主页',
      profileAvatar: '头像',
      collectingComments: '正在采集评论…',
      commentsProgress: '评论采集 {done}/{total}',
      commentsDone: '全量评论采集完成',
      stoppedComments: '已停止评论采集',
      stopComments: '停止评论采集',
      truncated: '已截断',
      previewLimitFull: '列表仅预览前 {threads} 条主评、每条前 {replies} 条子评；导出包含全部已采集数据',
      results: '搜索结果',
      resultCount: '共 {n} 条',
      noResults: '输入关键词后开始取数。',
      noMatches: '没有匹配视频，换个关键词或放宽筛选。',
      exportCsv: '一键导出',
      exportSheetsHint: '导出为 .xlsx：「链接数据」（含达人列）+「评论内容」两个 sheet',
      exported: '已导出 {n} 条',
      noExport: '暂无可导出的数据',

      play: '播放',
      like: '点赞',
      comment: '评论',
      collect: '收藏',
      share: '转发',
      follower: '粉丝',
      unknown: '—',
      publishAt: '发布时间',
      elapsed: '发布后',
      hours: '小时',
      daysUnit: '天',
      openOriginal: '打开原视频',
      untitled: '（无标题）',
      anonymous: '匿名',
      placeholder: '抖音',

      linkBatchTitle: '批量链接取数',
      linkBatchHint: '粘贴一个或多个视频链接，读取后一次性导出全部结果。',
      linkEmpty: '粘贴链接后开始读取。',
      startRead: '开始读取',
      reading: '正在读取…',
      stopRead: '停止读取',
      stoppedRead: '已停止读取',
      readDone: '链接读取完成',
      readEstimate: '将读取 {links} 条链接，每条调用一次视频详情接口。',
      readResults: '读取结果',
      readSummary: '成功 {ok} / {total} 条链接',
      readFailed: '读取失败',
      loading: '正在加载…',

      commentsTitle: '评论采集',
      commentResults: '采集结果',
      commentsHint: '批量导入链接，逐条返回主评论与子评论及点赞数。主评论按所选上限翻页，子评论不限条数全部翻页；数据量大时会非常慢并大量消耗评论额度，可随时停止。',
      linksLabel: '视频链接（每行一个，最多 200 条）',
      linksPlaceholder: 'https://www.douyin.com/video/7xxxxxxxxxxxxxxxxx\n7xxxxxxxxxxxxxxxxx\n每行一个链接或 aweme_id',
      linksCount: '已识别 {n} 条链接',
      linksTruncated: '实际 {total} 条，单次最多采集 200 条',
      linksEmpty: '请先粘贴或导入视频链接。',
      chooseFile: '从 Excel/CSV 导入',
      fileHint: '支持 .xlsx / .csv，自动提取链接或 aweme_id',
      fileLoaded: '{name} · 已识别 {n} 条',
      fileTruncated: '文件共 {total} 条，单次最多采集 200 条',
      fileError: '导入失败',
      maxComments: '每个视频主评论上限',
      custom: '自定义',
      customComments: '自定义条数（1-2000）',
      maxCommentsHint: '主评论按所选上限翻页；子评论不限条数，全部翻页采集。',
      includeReplies: '同时采集子评论',
      collectEstimate: '将采集 {links} 条链接，每个视频最多 {max} 条主评论，子评论不限。',
      startCollect: '开始采集',
      stop: '停止采集',
      stopped: '已停止采集',
      collecting: '正在采集…',
      progress: '已处理 {done}/{total}',
      collectSummary: '成功 {ok} / {total} 条链接，共 {comments} 条主评论',
      collectDone: '评论采集完成',
      collectFailed: '采集失败',
      noCommentResults: '还没有采集结果。',
      commentsEmpty: '没有采集到评论。',
      mainComments: '主评论',
      subComments: '子评论',
      totalComments: '总评论',
      expandComments: '展开评论',
      collapse: '收起',
      expand: '展开',
      exportComments: '导出全部评论',
      historyTitle: '历史记录',
      historyCount: '共 {n} 条',
      historyEmpty: '还没有历史记录。',
      historyClear: '清空历史',
      historyClearConfirm: '确定清空当前页面的历史记录吗？',
      historyExport: '导出',
      historyOpenHint: '点击查看详情',
      historyDetailTitle: '历史记录详情',
      historyDetailRows: '共 {n} 行',
      historyDetailTruncated: '仅预览前 {n} 行，完整数据请导出',
      close: '关闭',
      detailTitle: '视频数据详情',
      detailHint: '点击查看详细数据',
      detailAwemeId: '视频 ID',
      capturedAt: '采集时间',
      detailComments: '评论数据',
      historyTooLarge: '本次数据超过 20MB，未保存历史',
      historySaveFailed: '历史保存失败',
      historyKind_keyword: '关键词取数',
      historyKind_keyword_comments: '关键词评论',
      historyKind_link: '链接取数',
      historyKind_link_comments: '链接评论',
      historyKind_comments: '评论采集',
      historyKind_keyword_profiles: '关键词达人',
      historyKind_link_profiles: '链接达人',
      refresh: '刷新',
      repliesError: '子评论加载失败',
      authorBadge: '作者',

      settingsTitle: '接口与采集设置',
      apiBase: '数据接口地址',
      searchKey: '搜索 Key',
      videoKey: '视频数据 Key',
      commentKey: '评论 Key',
      authorKey: '博主数据 Key',
      keyPlaceholder: '填写服务商提供的 Key',
      authorKeyHint: '采集「达人主页数据」必填；网关按接口授权，视频数据 Key 调不了',
      keysWarning: '请配置三个必填 Key：搜索、视频数据、评论。健康检查会各调用一次接口；博主数据 Key 用于达人主页数据，填写后也会一并测试。',
      usageTitle: 'Key 使用情况',
      usageRemaining: '网关剩余',
      usageUsed: '本机调用',
      usageUnconfigured: '未配置',
      usageRefresh: '刷新额度',
      usageChecked: '检查于',
      usageHint: '剩余额度来自网关 /tool/authorization/count；本机调用数从插件安装后开始统计。',
      save: '保存设置',
      saving: '保存中…',
      saved: '已保存，新的采集会立即使用。',
      storage: '数据存储',
      dbPath: '数据库',
      counts: '数据量',
      version: '版本',
      error: '出错了',
      testConnection: '测试全部 Key',
      testing: '测试中…',
      connectionOk: '连接正常',
      yes: '是',
      no: '否',
      csvKeywordHeader: '排名,aweme_id,视频链接,视频标题,作者,发布时间,播放,点赞,评论,收藏,转发,粉丝,话题,达人作品数,达人总获赞,达人关注,达人主页,达人简介',
      csvLinkHeader: '序号,aweme_id,视频链接,视频标题,作者,发布时间,播放,点赞,评论,收藏,转发,粉丝,发布后小时,采集时间,话题,状态,失败原因,达人作品数,达人总获赞,达人关注,达人主页,达人简介',
      sheetVideos: '链接数据',
      sheetComments: '评论内容',
      csvStatusOk: '成功',
      csvStatusFailed: '失败',
      csvCommentsHeader: '来源链接,aweme_id,视频标题,作者,主评ID,主评用户,主评内容,主评点赞,主评IP,主评时间,主评是否作者,子评ID,子评用户,子评内容,子评点赞,子评IP,子评时间,子评是否作者,备注',
    }

    const en = {
      nav: 'Douyin insights',
      title: 'Douyin insights',
      subtitle: 'Keyword fetch · link fetch · batch comment collection',
      tabKeyword: 'Keyword',
      tabLink: 'Link',
      tabComments: 'Comments',
      tabSettings: 'Settings',

      keyword: 'Keyword',
      searchPlaceholder: 'Keyword, e.g. cats, AI tutorial, shop',
      sort: 'Sort',
      sortGeneral: 'Relevance',
      sortLikes: 'Most liked',
      sortLatest: 'Newest',
      publish: 'Published',
      publishAll: 'Any time',
      publishDay: 'Last day',
      publishWeek: 'Last week',
      publishHalfYear: 'Last 6 months',
      count: 'Videos (max 1000; 10 per page)',
      search: 'Search',
      searching: 'Searching…',
      searchHint: 'Play counts are filled automatically; more videos mean more detail calls. 1000 videos means about 1000 detail calls and takes a while.',
      withFullComments: 'Also collect all comments',
      fullCommentsHint: 'Full comments page through every main comment and reply. Large result sets are very slow and consume a lot of comment quota; stop at any time. Caps: about 2000 main comments and 2000 replies per video.',
      withProfiles: 'Also collect creator profiles',
      profilesHint: 'Reads each result author’s profile once (followers, works, total likes, following, bio). One call per distinct creator, reused from the local cache for 30 minutes; more creators mean more creator calls (max 1000).',
      profilesNeedKey: 'No blogger data key yet: creator reads will be rejected by the gateway. Add it in Settings first.',
      profilesProgress: 'Creator data {done}/{total}',
      profilesDone: 'Creator profile collection finished',
      profilesFailed: 'Creator data failed',
      stopProfiles: 'Stop creators',
      collectingProfiles: 'Collecting creator data…',
      stoppedProfiles: 'Creator collection stopped',
      profilesEmpty: 'No creator data collected.',
      profileCardTitle: 'Creator profile',
      profileWorks: 'Works',
      profileFavorited: 'Total likes',
      profileFollowing: 'Following',
      profileHandle: 'Douyin ID',
      profileBio: 'Bio',
      profileRegion: 'Region',
      profileHome: 'Open profile',
      profileAvatar: 'Avatar',
      collectingComments: 'Collecting comments…',
      commentsProgress: 'Comments {done}/{total}',
      commentsDone: 'Full comment collection finished',
      stoppedComments: 'Comment collection stopped',
      stopComments: 'Stop comments',
      truncated: 'truncated',
      previewLimitFull: 'List previews the first {threads} main comments and {replies} replies each; the export contains everything collected',
      results: 'Results',
      resultCount: '{n} videos',
      noResults: 'Enter a keyword to start.',
      noMatches: 'No matching videos. Try another keyword or widen the filters.',
      exportCsv: 'Export',
      exportSheetsHint: 'Exports one .xlsx with two sheets: Link data (creator columns included) and Comments',
      exported: 'Exported {n} rows',
      noExport: 'Nothing to export yet',

      play: 'Plays',
      like: 'Likes',
      comment: 'Comments',
      collect: 'Saves',
      share: 'Shares',
      follower: 'Followers',
      unknown: '—',
      publishAt: 'Published',
      elapsed: 'Age',
      hours: 'h',
      daysUnit: 'd',
      openOriginal: 'Open original',
      untitled: '(untitled)',
      anonymous: 'Anonymous',
      placeholder: 'Douyin',

      linkBatchTitle: 'Batch link fetch',
      linkBatchHint: 'Paste one or more video links; read them and export all results at once.',
      linkEmpty: 'Paste links to start.',
      startRead: 'Read',
      reading: 'Reading…',
      stopRead: 'Stop',
      stoppedRead: 'Reading stopped',
      readDone: 'Link fetch finished',
      readEstimate: 'Reading {links} links, one video detail call each.',
      readResults: 'Results',
      readSummary: '{ok} of {total} links succeeded',
      readFailed: 'Fetch failed',
      loading: 'Loading…',

      commentsTitle: 'Comment collection',
      commentResults: 'Results',
      commentsHint: 'Import links in bulk and get each video’s main comments and replies with like counts. Main comments page up to the selected limit; replies have no cap. Large sets are very slow and consume a lot of quota; stop at any time.',
      linksLabel: 'Video links (one per line, up to 200)',
      linksPlaceholder: 'https://www.douyin.com/video/7xxxxxxxxxxxxxxxxx\n7xxxxxxxxxxxxxxxxx\nOne link or aweme_id per line',
      linksCount: '{n} links found',
      linksTruncated: '{total} found; up to 200 are collected at a time',
      linksEmpty: 'Paste or import video links first.',
      chooseFile: 'Import Excel/CSV',
      fileHint: 'Supports .xlsx / .csv; extracts links or aweme ids automatically',
      fileLoaded: '{name} · {n} links found',
      fileTruncated: 'The file has {total} links; up to 200 are collected at a time',
      fileError: 'Import failed',
      maxComments: 'Main comments limit per video',
      custom: 'Custom',
      customComments: 'Custom count (1-2000)',
      maxCommentsHint: 'Main comments page up to the selected limit; replies are paginated without a cap.',
      includeReplies: 'Collect replies',
      collectEstimate: 'Collecting {links} links, up to {max} main comments per video; replies uncapped.',
      startCollect: 'Start',
      stop: 'Stop',
      stopped: 'Collection stopped',
      collecting: 'Collecting…',
      progress: 'Processed {done}/{total}',
      collectSummary: '{ok} of {total} links succeeded, {comments} main comments',
      collectDone: 'Comment collection finished',
      collectFailed: 'Collection failed',
      noCommentResults: 'No results yet.',
      commentsEmpty: 'No comments collected.',
      mainComments: 'Main',
      subComments: 'Replies',
      totalComments: 'Total',
      expandComments: 'Show comments',
      collapse: 'Collapse',
      expand: 'Expand',
      exportComments: 'Export all comments',
      historyTitle: 'History',
      historyCount: '{n} records',
      historyEmpty: 'No history yet.',
      historyClear: 'Clear history',
      historyClearConfirm: 'Clear this page’s history?',
      historyExport: 'Export',
      historyOpenHint: 'Open details',
      historyDetailTitle: 'History detail',
      historyDetailRows: '{n} rows',
      historyDetailTruncated: 'Showing the first {n} rows; export for the full file',
      close: 'Close',
      detailTitle: 'Video details',
      detailHint: 'Click for details',
      detailAwemeId: 'Video ID',
      capturedAt: 'Captured at',
      detailComments: 'Comments',
      historyTooLarge: 'This export is over 20 MB and was not saved to history',
      historySaveFailed: 'Could not save history',
      historyKind_keyword: 'Keyword fetch',
      historyKind_keyword_comments: 'Keyword comments',
      historyKind_link: 'Link fetch',
      historyKind_link_comments: 'Link comments',
      historyKind_comments: 'Comment collection',
      historyKind_keyword_profiles: 'Keyword creators',
      historyKind_link_profiles: 'Link creators',
      refresh: 'Refresh',
      repliesError: 'Reply loading failed',
      authorBadge: 'Author',

      settingsTitle: 'Gateway and collection',
      apiBase: 'Gateway URL',
      searchKey: 'Search key',
      videoKey: 'Video data key',
      commentKey: 'Comment key',
      authorKey: 'Blogger data key',
      keyPlaceholder: 'Key from your data provider',
      authorKeyHint: 'Required for creator profiles; the gateway authorises per endpoint, so the video data key cannot call it.',
      keysWarning: 'Configure the three required keys: search, video data, and comments. The health check calls each endpoint once; the blogger data key powers creator profiles and is tested too once set.',
      usageTitle: 'Key usage',
      usageRemaining: 'Gateway left',
      usageUsed: 'Local calls',
      usageUnconfigured: 'Not configured',
      usageRefresh: 'Refresh quota',
      usageChecked: 'Checked',
      usageHint: 'Remaining balance comes from /tool/authorization/count; local call counts start when the plugin is installed.',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved. New collections pick it up immediately.',
      storage: 'Storage',
      dbPath: 'Database',
      counts: 'Rows',
      version: 'Version',
      error: 'Something went wrong',
      testConnection: 'Test all keys',
      testing: 'Testing…',
      connectionOk: 'Connected',
      yes: 'Yes',
      no: 'No',
      csvKeywordHeader: 'Rank,aweme_id,URL,Title,Author,Published,Plays,Likes,Comments,Saves,Shares,Followers,Hashtags,Creator works,Creator total likes,Creator following,Creator profile,Creator bio',
      csvLinkHeader: 'Rank,aweme_id,URL,Title,Author,Published,Plays,Likes,Comments,Saves,Shares,Followers,Age(hours),Captured at,Hashtags,Status,Failure reason,Creator works,Creator total likes,Creator following,Creator profile,Creator bio',
      sheetVideos: 'Link data',
      sheetComments: 'Comments',
      csvStatusOk: 'OK',
      csvStatusFailed: 'Failed',
      csvCommentsHeader: 'Source link,aweme_id,Video title,Author,Main cid,Main user,Main text,Main likes,Main IP,Main time,Main is author,Reply cid,Reply user,Reply text,Reply likes,Reply IP,Reply time,Reply is author,Note',
    }

    const dict = { zh, en }

    // ---------- formatting ----------

    function fmtCount(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      if (n >= 100000000) return `${(n / 100000000).toFixed(2)}亿`
      if (n >= 10000) return `${(n / 10000).toFixed(2)}万`
      return String(Math.round(n))
    }

    function fmtExact(value) {
      const n = Number(value)
      return Number.isFinite(n) ? n.toLocaleString(undefined) : '—'
    }

    function fmtDate(ms) {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '—'
      return new Date(n).toLocaleString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    }

    function fmtHours(hours, t) {
      if (hours === null || hours === undefined || hours === '') return '—'
      const n = Number(hours)
      if (!Number.isFinite(n)) return '—'
      if (n >= 48) return `${(n / 24).toFixed(1)}${t?.('daysUnit') ?? '天'}`
      return `${n.toFixed(1)}${t?.('hours') ?? '小时'}`
    }

    function stamp() {
      const date = new Date()
      const pad = value => String(value).padStart(2, '0')
      return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
    }

    function safeName(value) {
      const text = String(value ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '-')
      return text === '' ? 'export' : text.slice(0, 40)
    }

    function csvCell(value) {
      const text = String(value ?? '')
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    }

    /** @param {string[]} header - column labels. @param {Array<Array<unknown>>} rows - values. */
    function csvContent(header, rows) {
      const lines = [header, ...rows].map(row => row.map(csvCell).join(','))
      return `\uFEFF${lines.join('\r\n')}`
    }

    /** @param {Blob} blob - file bytes. @param {string} name - download name. */
    function downloadBlob(blob, name) {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }

    /** @param {string} filename - export name. @returns {string} the same name with .xlsx. */
    function xlsxFileName(filename) {
      return `${String(filename ?? 'douyin-export').replace(/\.(csv|xlsx)$/i, '')}.xlsx`
    }

    /** @param {string} filename - download name. @param {string} content - full file text. */
    function downloadText(filename, content, type = 'text/csv;charset=utf-8') {
      downloadBlob(new Blob([content], { type }), filename)
    }

    /**
     * Hand the built CSV to the Host, which turns it into a real .xlsx and sends
     * the bytes back. Keeps one spreadsheet writer instead of a browser-side lib.
     * @param {string} filename - requested download name.
     * @param {string} content - exported CSV text.
     */
    async function downloadXlsx(filename, content, sheetName = '数据') {
      return downloadSheets(filename, [{ name: sheetName, csv: content }])
    }

    /**
     * Ask the Host for one workbook with several tabs and download it.
     * @param {string} filename - requested download name.
     * @param {Array<{name: string, csv: string}>} sheets - tabs in order.
     */
    async function downloadSheets(filename, sheets) {
      const response = await fetch(`${API}/export-xlsx`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename, sheets }),
      })
      if (!response.ok) {
        const text = await response.text()
        let body = null
        try { body = text === '' ? null : JSON.parse(text) } catch { body = null }
        throw new Error(body?.error ?? `HTTP ${response.status}`)
      }
      downloadBlob(await response.blob(), xlsxFileName(filename))
    }

    /**
     * Download a UTF-8 (BOM) CSV; Excel opens it directly with Chinese text.
     * @param {string} filename - download name.
     * @param {string[]} header - column labels.
     * @param {Array<Array<unknown>>} rows - cell values.
     */
    function downloadCsv(filename, header, rows) {
      downloadText(filename, csvContent(header, rows))
    }

    /** Download a stored history CSV from the Host. */
    async function downloadFromApi(path) {
      const response = await fetch(`${API}${path}`)
      if (!response.ok) {
        const text = await response.text()
        let body = null
        try { body = text === '' ? null : JSON.parse(text) } catch { body = null }
        throw new Error(body?.error ?? `HTTP ${response.status}`)
      }
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const fallback = /filename="([^"]+)"/.exec(disposition)
      let name = fallback?.[1] ?? 'douyin-export.csv'
      const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
      if (encoded !== null) {
        try { name = decodeURIComponent(encoded[1]) } catch { /* keep fallback */ }
      }
      downloadBlob(blob, name)
    }

    const HISTORY_MAX_CONTENT = 20 * 1024 * 1024
    /** Creator reads per /profiles request: small enough for a smooth progress bar. */
    const PROFILE_CHUNK = 8

    /**
     * Persist one workbook snapshot in the Host history.
     * @param {{kind: string, title: string, summary: string, filename: string,
     *   sheets: Array<{name: string, csv: string}>}} entry - snapshot.
     * @returns {Promise<{ok: boolean, error?: string}>} save result.
     */
    async function saveExportHistory({ kind, title, summary, filename, sheets }) {
      const tabs = Array.isArray(sheets) ? sheets.filter(sheet => sheet !== undefined && typeof sheet.csv === 'string') : []
      if (tabs.length === 0) return { ok: false, error: 'empty' }
      const size = tabs.reduce((sum, sheet) => sum + new Blob([sheet.csv]).size, 0)
      if (size > HISTORY_MAX_CONTENT) return { ok: false, error: 'too_large' }
      await request('/export-history/save', {
        method: 'POST',
        body: JSON.stringify({ kind, title, summary, filename, sheets: tabs }),
      })
      return { ok: true }
    }

    /** @param {number} value - byte count. */
    function fmtBytes(value) {
      const n = Number(value)
      if (!Number.isFinite(n) || n <= 0) return '0 B'
      if (n < 1024) return `${Math.round(n)} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      return `${(n / 1024 / 1024).toFixed(1)} MB`
    }

    /** Collapse a video URL and its bare aweme id to one stable key. */
    function targetKey(target) {
      const text = String(target ?? '')
      const inUrl = /(?:video|note|slides|share\/(?:video|slides))\/(\d{6,25})/.exec(text)
      if (inUrl !== null) return inUrl[1]
      const digits = /^(\d{15,25})$/.exec(text)
      return digits === null ? text : digits[1]
    }

    /** Pull every Douyin link, video URL, or standalone aweme id out of text. */
    function extractTargets(text, limit = 200) {
      const found = []
      const seen = new Set()
      const push = value => {
        const target = String(value ?? '').trim().replace(/[)"'。，,;；]+$/, '')
        const key = targetKey(target)
        if (target === '' || seen.has(key)) return
        seen.add(key)
        // Keep only the canonical video URL. Share links carry tracking params
        // (region, mid, share_token, …) that the reader never uses, so a pasted
        // link is reduced to https://www.douyin.com/video/<aweme_id>.
        found.push(/^\d{6,25}$/.test(key) ? `https://www.douyin.com/video/${key}` : target)
      }
      const url = /https?:\/\/[^\s"'<>，,]+/g
      let match
      while ((match = url.exec(text)) !== null) {
        if (/douyin\.com|iesdouyin\.com|amemv\.com/i.test(match[0])) push(match[0])
      }
      const video = /(?:video|note|slides|share\/(?:video|slides))\/(\d{6,25})/g
      while ((match = video.exec(text)) !== null) push(match[1])
      // Bare ids are only trusted outside URLs: share links carry unrelated 15-25
      // digit query params (e.g. mid=7504999503997553449) that are not aweme ids.
      const outsideUrls = text.replace(/https?:\/\/[^\s"'<>，,]+/g, ' ')
      const digits = /(?:^|[^0-9A-Za-z_=&#])(\d{15,25})(?![0-9A-Za-z_])/g
      while ((match = digits.exec(outsideUrls)) !== null) push(match[1])
      return found.slice(0, limit)
    }

    /**
     * Flatten collected comment threads into the export row shape.
     * @param {Array<{target?: string, video?: object, comments?: object[], threads?: object[],
     *   commentsError?: string|null, error?: string|null, mainTruncated?: boolean}>} items - per-video results.
     * @param {Function} t - locale lookup.
     * @returns {Array<Array<unknown>>} rows with 19 columns.
     */
    function buildCommentRows(items, t) {
      const rows = []
      for (const item of items) {
        const video = item.video ?? {}
        const threads = item.comments ?? item.threads ?? []
        const failure = item.commentsError ?? item.error ?? null
        const base = [item.target ?? video.awemeUrl ?? '', video.awemeId || '', video.desc ?? '', video.nickname ?? '']
        if (threads.length === 0) {
          rows.push([...base, ...Array(14).fill(''), failure ? `${t('collectFailed')}: ${failure}` : t('commentsEmpty')])
          continue
        }
        for (const thread of threads) {
          const main = [
            thread.cid, thread.nickname ?? '', thread.text ?? '', thread.diggCount ?? 0,
            thread.ipLabel ?? '', fmtDate(thread.createTime), thread.isAuthor ? t('yes') : t('no'),
          ]
          const replies = thread.replies ?? []
          const note = thread.replyError
            ? `${t('repliesError')}: ${thread.replyError}`
            : thread.repliesTruncated ? t('truncated') : ''
          if (replies.length === 0) {
            rows.push([...base, ...main, ...Array(7).fill(''), note])
          } else {
            for (const reply of replies) {
              rows.push([
                ...base, ...main,
                reply.cid, reply.nickname ?? '', reply.text ?? '', reply.diggCount ?? 0,
                reply.ipLabel ?? '', fmtDate(reply.createTime), reply.isAuthor ? t('yes') : t('no'), note,
              ])
            }
          }
        }
        if (failure) rows.push([...base, ...Array(14).fill(''), `${t('collectFailed')}: ${failure}`])
        if (item.mainTruncated) rows.push([...base, ...Array(14).fill(''), `${t('truncated')}: ${t('mainComments')}`])
      }
      return rows
    }

    /** @param {Function} t - locale lookup. @param {object[]} items - search results. @param {string} keywordValue - query. */
    function keywordCsv(t, items, keywordValue) {
      const rows = items.map((item, index) => [
        index + 1,
        item.awemeId,
        item.awemeUrl || `https://www.douyin.com/video/${item.awemeId}`,
        item.desc ?? '',
        item.nickname ?? '',
        fmtDate(item.createTime),
        item.playCount,
        item.diggCount,
        item.commentCount,
        item.collectCount,
        item.shareCount,
        item.followerCount,
        (item.hashtags ?? []).map(tag => `#${tag}`).join(' '),
        ...creatorCells(item.profile),
      ])
      return {
        content: csvContent(t('csvKeywordHeader').split(','), rows),
        filename: `douyin-keyword-${safeName(keywordValue)}-${stamp()}.csv`,
        rows: rows.length,
      }
    }

    /**
     * One row per input link, successful or not. A failed read keeps its source
     * URL plus the Host's error text, so the export says why a link is missing.
     * @param {Function} t - locale lookup.
     * @param {object[]} items - link results in input order, failures included.
     */
    function linkCsv(t, items) {
      const rows = items.map((item, index) => {
        const rank = index + 1
        const video = item !== undefined && item.ok === true ? item.video : null
        if (video === null || video === undefined) {
          return [
            rank, '', item?.target ?? '', '', '', '',
            '', '', '', '', '', '', '', '', '',
            t('csvStatusFailed'), item?.error ?? '',
            ...creatorCells(item?.profile),
          ]
        }
        return [
          rank, video.awemeId, video.awemeUrl, video.desc ?? '', video.nickname ?? '', fmtDate(video.createTime),
          video.playCount, video.diggCount, video.commentCount, video.collectCount, video.shareCount,
          video.followerCount, video.elapsedHours === null || video.elapsedHours === undefined ? '' : Number(video.elapsedHours).toFixed(2),
          fmtDate(item.capturedAt ?? Date.now()), (video.hashtags ?? []).map(tag => `#${tag}`).join(' '),
          t('csvStatusOk'), '',
          ...creatorCells(item?.profile),
        ]
      })
      return { content: csvContent(t('csvLinkHeader').split(','), rows), filename: `douyin-links-${stamp()}.csv`, rows: rows.length }
    }

    /** The five creator columns every video sheet ends with. */
    function creatorCells(profile) {
      if (profile === undefined || profile === null) return ['', '', '', '', '']
      return [
        profile.awemeCount ?? 0,
        profile.totalFavorited ?? 0,
        profile.followingCount ?? 0,
        profile.homeUrl ?? '',
        profile.signature ?? '',
      ]
    }

    /** @param {object[]} items - results carrying an optional `profile`. @returns {number} distinct creators read. */
    function creatorCount(items) {
      const seen = new Set()
      for (const item of items) {
        const secUid = itemSecUid(item)
        if (secUid !== '' && item?.profile !== undefined) seen.add(secUid)
      }
      return seen.size
    }

    /** @param {Function} t - locale lookup. @param {object[]} items - per-video comment results. @param {string} prefix - filename prefix. */
    function commentsCsv(t, items, prefix) {
      const rows = buildCommentRows(items, t)
      return { content: csvContent(t('csvCommentsHeader').split(','), rows), filename: `${prefix}-${stamp()}.csv`, rows: rows.length }
    }

    // ---------- creator profiles ----------

    /** The creator id of a keyword result or a link result. */
    function itemSecUid(item) {
      return String(item?.secUid ?? item?.video?.secUid ?? '')
    }

    /** Merge one round of creator results into a result list, keeping identity when nothing changed. */
    function applyProfilesToItems(items, entries) {
      let changed = false
      const next = items.map(item => {
        const secUid = itemSecUid(item)
        const entry = secUid === '' ? undefined : entries.get(secUid)
        if (entry === undefined) return item
        changed = true
        return entry.profile === undefined
          ? { ...item, profile: undefined, profileError: entry.error ?? '未知错误' }
          : { ...item, profile: entry.profile, profileError: null }
      })
      return changed ? next : items
    }

    /**
     * The comments sheet of a two-sheet export: one row per comment, the same
     * shape the comment page uses, and a bare header when nothing was collected.
     * @param {Function} t - locale lookup.
     * @param {object[]} items - results, with `target` plus optional comments.
     * @param {(item: object) => string} targetOf - how that page names the source link.
     * @returns {{name: string, csv: string}} sheet payload.
     */
    function commentSheet(t, items, targetOf) {
      const rows = items
        .filter(item => item.comments !== undefined || (item.commentsError !== undefined && item.commentsError !== null))
        .map(item => ({
          target: targetOf(item),
          video: item.video ?? item,
          comments: item.comments,
          commentsError: item.commentsError,
          mainTruncated: item.commentsMainTruncated === true,
        }))
      return { name: t('sheetComments'), csv: commentsCsv(t, rows, 'douyin-comments').content }
    }

    // ---------- http ----------

    async function request(path, options) {
      const response = await fetch(`${API}${path}`, {
        ...options,
        headers: { 'content-type': 'application/json', ...(options?.headers ?? {}) },
      })
      const text = await response.text()
      let body = null
      try { body = text === '' ? null : JSON.parse(text) } catch { body = null }
      if (!response.ok || body === null) {
        const failure = new Error(body?.error ?? `HTTP ${response.status}`)
        // The Host tags configuration failures (e.g. a missing creator key), so
        // callers can stop a batch instead of repeating the same failure.
        failure.code = typeof body?.code === 'string' ? body.code : ''
        failure.status = response.status
        throw failure
      }
      return body
    }

    /**
     * Fetch every page of comments for a batch of videos (2 concurrent workers).
     * @param {{items: Array<{target: string}>, signal?: AbortSignal,
     *   onProgress?: (done: number, total: number) => void,
     *   onItem?: (index: number, data: object) => void}} options - batch input.
     * @returns {Promise<Array<object|undefined>>} per-item comment bundles.
     */
    async function collectCommentsForItems({ items, signal, onProgress, onItem }) {
      const output = new Array(items.length)
      let next = 0
      let done = 0
      const worker = async () => {
        while (next < items.length && signal?.aborted !== true) {
          const index = next++
          const target = items[index].target
          try {
            const bundle = await request(`/comments?target=${encodeURIComponent(target)}&full=1`, { signal })
            output[index] = {
              threads: bundle.threads ?? [],
              total: bundle.total ?? 0,
              mainTruncated: bundle.mainTruncated === true,
              repliesTruncated: bundle.repliesTruncated === true,
            }
          } catch (cause) {
            if (signal?.aborted) break
            output[index] = { error: cause.message }
          }
          done++
          onProgress?.(done, items.length)
          onItem?.(index, output[index])
        }
      }
      await Promise.all([worker(), worker()])
      return output
    }

    /**
     * Read creator profiles for a batch of results.
     *
     * The Host reads the creators of one request and answers when all of them are
     * done, so a single huge request would make a 200-link batch look frozen. This
     * walks the batch in small chunks instead: one HTTP call per chunk keeps the
     * progress bar moving and paints each round of creator cards immediately.
     * @param {{items: object[], signal?: AbortSignal,
     *   onProgress?: (done: number, total: number) => void,
     *   onApply?: (entries: Map<string, object>) => void}} options - batch input.
     * @returns {Promise<Map<string, {secUid: string, profile?: object, error?: string}>>} by sec_uid.
     */
    async function collectProfilesForItems({ items, signal, onProgress, onApply }) {
      const order = []
      const seen = new Set()
      for (const item of items) {
        const secUid = itemSecUid(item)
        if (secUid === '' || seen.has(secUid)) continue
        seen.add(secUid)
        order.push(secUid)
      }
      const results = new Map()
      onProgress?.(0, order.length)
      for (let start = 0; start < order.length; start += PROFILE_CHUNK) {
        if (signal?.aborted === true) break
        const slice = order.slice(start, start + PROFILE_CHUNK)
        const entries = new Map()
        try {
          const body = await request('/profiles', {
            method: 'POST',
            body: JSON.stringify({ secUids: slice }),
            signal,
          })
          for (const entry of body.items ?? []) {
            const value = entry.ok === true
              ? { secUid: entry.secUid, profile: entry.profile }
              : { secUid: entry.secUid, error: entry.error ?? '未知错误' }
            results.set(entry.secUid, value)
            entries.set(entry.secUid, value)
          }
        } catch (cause) {
          // Key problems fail every creator the same way: surface one message
          // for the whole batch instead of painting rows red.
          if (signal?.aborted === true || String(cause.code ?? '').startsWith('author_')) throw cause
          for (const secUid of slice) {
            const value = { secUid, error: cause.message }
            results.set(secUid, value)
            entries.set(secUid, value)
          }
        }
        if (entries.size > 0) onApply?.(entries)
        onProgress?.(Math.min(order.length, start + slice.length), order.length)
      }
      return results
    }

    /**
     * Load the export history for one panel scope.
     * @param {'keyword'|'link'|'comments'} scope - page history scope.
     */
    function useExportHistory(scope) {
      const [items, setItems] = useState([])
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const load = async () => {
        setLoading(true); setError('')
        try {
          const body = await request(`/export-history/list?scope=${encodeURIComponent(scope)}&limit=50`)
          setItems(Array.isArray(body.items) ? body.items : [])
        } catch (cause) {
          setError(cause.message)
        } finally {
          setLoading(false)
        }
      }
      useEffect(() => { void load() }, [scope])
      return { items, loading, error, reload: load }
    }

    /**
     * Modal preview of one saved history CSV: the header row plus the first rows
     * from the Host, with the full file still one click away.
     * @param {{t: Function, item: object, onClose: Function, onExport: Function}} props - panel props.
     */
    function HistoryDetail({ t, item, onClose, onExport }) {
      const [state, setState] = useState({ status: 'loading', data: null, error: '' })
      const [video, setVideo] = useState(null)
      const [sheet, setSheet] = useState(0)
      useEffect(() => {
        let cancelled = false
        request(`/export-history/preview?id=${encodeURIComponent(item.id)}&limit=200&sheet=${sheet}`)
          .then(body => { if (!cancelled) setState({ status: 'ready', data: body, error: '' }) })
          .catch(cause => { if (!cancelled) setState({ status: 'error', data: null, error: cause.message }) })
        return () => { cancelled = true }
      }, [item.id, sheet])
      useEffect(() => {
        // A nested video detail handles Escape itself; keep this panel open.
        const onKey = event => { if (event.key === 'Escape' && video === null) onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose, video])
      const data = state.data
      const body = state.status === 'loading'
        ? h('div', { className: 'dyd-loading' }, h(Spinner), t('loading'))
        : state.status === 'error'
          ? h('div', { className: 'dyd-error dyd-error-sm' }, state.error)
          : h('div', { className: 'dyd-modal-body' },
            h('div', { className: 'dyd-muted' }, t('historyDetailRows').replace('{n}', String(data.totalRows))),
            data.sheetNames !== undefined && data.sheetNames.length > 1
              ? h('div', { className: 'dyd-sheet-tabs' }, data.sheetNames.map((name, index) => h(Btn, {
                key: name,
                size: 'sm',
                variant: index === data.sheet ? 'default' : 'ghost',
                onClick: event => { event.stopPropagation(); setSheet(index) },
              }, name)))
              : null,
            h('div', { className: 'dyd-table-wrap' },
              h('table', { className: 'dyd-table' },
                h('thead', null, h('tr', null, data.columns.map((column, index) => h('th', { key: index }, column)))),
                h('tbody', null, data.rows.map((row, rowIndex) => {
                  // Video exports rebuild the same detail panel; comment exports stay a plain table.
                  const rowDetail = detailFromCsvRow(t, data.columns, row)
                  return h('tr', {
                    key: rowIndex,
                    className: rowDetail === null ? undefined : 'dyd-row-open',
                    ...(rowDetail === null ? {} : openDetailProps(t, () => setVideo(rowDetail), rowDetail.title)),
                  }, data.columns.map((_, cellIndex) => h('td', {
                    key: cellIndex, title: row[cellIndex] ?? '',
                  }, row[cellIndex] ?? '')))
                })))),
            data.truncated
              ? h('div', { className: 'dyd-muted' }, t('historyDetailTruncated').replace('{n}', String(data.rows.length)))
              : null)
      const overlay = h('div', { className: 'dyd-overlay', onClick: onClose },
        h('div', {
          className: 'dyd-modal', role: 'dialog', 'aria-modal': 'true',
          'aria-label': t('historyDetailTitle'), onClick: event => event.stopPropagation(),
        },
        h('div', { className: 'dyd-modal-head' },
          h('h3', { title: item.title }, item.title),
          h('div', { className: 'dyd-inline-actions' },
            h(Btn, { size: 'sm', onClick: () => onExport(item) }, t('historyExport')),
            h(Btn, { size: 'sm', variant: 'ghost', onClick: onClose, 'aria-label': t('close') }, t('close')))),
        h('div', { className: 'dyd-muted' }, `${t(`historyKind_${item.kind.replace(/-/g, '_')}`)} · ${item.summary} · ${fmtDate(item.createdAt)} · ${fmtBytes(item.size)} · ${item.filename}`),
        body),
        video === null ? null : h(VideoDetail, { t, detail: video, onClose: () => setVideo(null) }))
      return createPortal === null ? overlay : createPortal(overlay, document.body)
    }

    /** Collapsible history list: a row opens its detail, its button exports the file. */
    function HistoryPanel({ t, history, onClear, onExport }) {
      const [open, setOpen] = useState(true)
      const [detail, setDetail] = useState(null)
      const items = history.items
      return h('div', { className: 'dyd-section dyd-history-panel' },
        h('div', { className: 'dyd-section-head' },
          h('div', { className: 'dyd-inline-actions' },
            h('h3', null, t('historyTitle')),
            h('span', { className: 'dyd-muted' }, t('historyCount').replace('{n}', String(items.length)))),
          h('div', { className: 'dyd-inline-actions' },
            h(Btn, { size: 'sm', variant: 'ghost', onClick: () => setOpen(value => !value) }, open ? t('collapse') : t('expand')),
            h(Btn, { size: 'sm', onClick: () => history.reload(), busy: history.loading }, t('refresh')),
            h(Btn, { size: 'sm', variant: 'danger', onClick: onClear }, t('historyClear')))),
        history.error === '' ? null : h('div', { className: 'dyd-error dyd-error-sm' }, history.error),
        open
          ? (history.loading
            ? h('div', { className: 'dyd-loading' }, h(Spinner), t('loading'))
            : items.length === 0
              ? h(Empty, null, t('historyEmpty'))
              : h('div', { className: 'dyd-history-list' }, items.map(item => h('div', { key: item.id, className: 'dyd-history-row' },
                h('div', {
                  className: 'dyd-history-main dyd-history-open', role: 'button', tabIndex: 0,
                  title: t('historyOpenHint'), 'aria-label': `${t('historyOpenHint')}: ${item.title}`,
                  onClick: () => setDetail(item),
                  onKeyDown: event => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    setDetail(item)
                  },
                },
                h('div', { className: 'dyd-history-head' },
                  h(Chip, { tone: 'idle' }, t(`historyKind_${item.kind.replace(/-/g, '_')}`)),
                  h('strong', { className: 'dyd-history-title', title: item.title }, item.title)),
                h('div', { className: 'dyd-muted' }, `${item.summary} · ${fmtDate(item.createdAt)} · ${fmtBytes(item.size)}`)),
                h('div', { className: 'dyd-history-actions' },
                  h(Btn, { size: 'sm', onClick: () => onExport(item) }, t('historyExport')))))))
          : null,
        detail === null ? null : h(HistoryDetail, { t, item: detail, onClose: () => setDetail(null), onExport }))
    }

    // ---------- small components ----------

    function Btn({ children, variant = 'default', size = 'md', busy = false, disabled = false, ...rest }) {
      const cls = `dyd-btn dyd-btn-${variant} dyd-btn-${size}${busy ? ' is-busy' : ''}`
      return h('button', { type: 'button', className: cls, ...rest, disabled: busy || disabled }, busy ? h(Spinner, { small: true }) : null, children)
    }

    function Spinner({ small }) {
      return h('span', { className: `dyd-spinner${small ? ' dyd-spinner-sm' : ''}`, 'aria-hidden': true })
    }

    function Stat({ label, value, accent }) {
      return h('div', { className: 'dyd-stat' },
        h('span', { className: 'dyd-stat-label' }, label),
        h('span', { className: `dyd-stat-value${accent ? ' dyd-accent' : ''}` }, value))
    }

    function Chip({ tone = 'idle', children }) {
      return h('span', { className: `dyd-chip dyd-chip-${tone}` }, children)
    }

    function keyLabel(t, name) {
      return t({ search: 'searchKey', video: 'videoKey', comment: 'commentKey', author: 'authorKey' }[name] ?? 'searchKey')
    }

    function Field({ label, hint, wide = false, children }) {
      return h('label', { className: `dyd-field${wide ? ' dyd-field-wide' : ''}` },
        h('span', { className: 'dyd-field-label' }, label),
        children,
        hint === undefined ? null : h('span', { className: 'dyd-field-hint' }, hint))
    }

    function Empty({ children }) {
      return h('div', { className: 'dyd-empty' }, children)
    }

    function Icon({ name, size = 16 }) {
      const paths = {
        search: h('circle', { cx: 11, cy: 11, r: 6.5 }), search2: h('path', { d: 'M16 16l4 4' }),
        refresh: h('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5' }),
        download: h('path', { d: 'M12 3v12m0 0l-4-4m4 4l4-4M5 20h14' }),
        external: h('path', { d: 'M14 4h6v6M20 4l-8 8M18 13v6H5V6h6' }),
      }
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        paths[name] ?? null, name === 'search' ? paths.search2 : null)
    }

    function VideoStats({ video, t }) {
      return h('div', { className: 'dyd-stats' },
        h(Stat, { label: t('play'), value: fmtCount(video.playCount) }),
        h(Stat, { label: t('like'), value: fmtCount(video.diggCount) }),
        h(Stat, { label: t('comment'), value: fmtCount(video.commentCount) }),
        h(Stat, { label: t('collect'), value: fmtCount(video.collectCount) }),
        h(Stat, { label: t('share'), value: fmtCount(video.shareCount) }))
    }

    function VideoHead({ t, video, actions, children }) {
      return h('div', { className: 'dyd-video-head' },
        !video.coverUrl
          ? h('div', { className: 'dyd-cover dyd-thumb-empty' }, t('placeholder'))
          : h('img', { className: 'dyd-cover', src: video.coverUrl, alt: '', referrerPolicy: 'no-referrer' }),
        h('div', { className: 'dyd-video-headmain' },
          h('a', {
            className: 'dyd-video-title', href: video.awemeUrl, target: '_blank', rel: 'noreferrer', title: t('openOriginal'),
            onClick: event => event.stopPropagation(),
          }, video.desc || t('untitled')),
          h('div', { className: 'dyd-result-meta' },
            h('span', null, `@${video.nickname || '—'}`),
            h('span', null, `${t('publishAt')} ${fmtDate(video.createTime)}`),
            h('span', null, `${t('follower')} ${fmtCount(video.followerCount)}`),
            video.elapsedHours === null || video.elapsedHours === undefined
              ? null
              : h('span', null, `${t('elapsed')} ${fmtHours(video.elapsedHours, t)}`)),
          h('div', { className: 'dyd-tags' }, (video.hashtags ?? []).map(tag => h('span', { key: tag, className: 'dyd-tag' }, `#${tag}`))),
          children),
        actions === undefined || actions === null ? null : h('div', { className: 'dyd-video-actions' }, actions))
    }

    /** Exact number for the detail view; zero and missing both read as a dash. */
    function detailNumber(value) {
      const n = Number(value)
      if (value === '' || value === null || value === undefined || !Number.isFinite(n) || n <= 0) return '—'
      return fmtExact(n)
    }

    /** @param {object} video - normalized video. @returns {object} detail-view data. */
    function detailFromVideo(t, video) {
      const id = video.awemeId ?? ''
      return {
        awemeId: id,
        title: video.desc || t('untitled'),
        author: video.nickname || '—',
        url: video.awemeUrl || (id === '' ? '' : `https://www.douyin.com/video/${id}`),
        coverUrl: video.coverUrl ?? '',
        published: fmtDate(video.createTime),
        elapsed: video.elapsedHours === null || video.elapsedHours === undefined ? '' : fmtHours(video.elapsedHours, t),
        capturedAt: '',
        stats: [
          [t('play'), video.playCount],
          [t('like'), video.diggCount],
          [t('comment'), video.commentCount],
          [t('collect'), video.collectCount],
          [t('share'), video.shareCount],
          [t('follower'), video.followerCount],
        ],
        hashtags: video.hashtags ?? [],
        profile: video.profile,
        comments: video.comments,
        commentsTotal: video.commentsTotal,
      }
    }

    /** Column order of the two video-level exports, used to rebuild history rows. */
    const CSV_VIDEO_FIELDS = {
      keyword: ['rank', 'awemeId', 'url', 'title', 'author', 'published', 'play', 'like', 'comment', 'collect', 'share', 'followers', 'hashtags'],
      link: ['rank', 'awemeId', 'url', 'title', 'author', 'published', 'play', 'like', 'comment', 'collect', 'share', 'followers', 'elapsed', 'capturedAt', 'hashtags', 'status', 'reason'],
    }

    /** Field order of a saved video CSV, or null when the record holds comments. */
    function csvVideoFields(t, columns) {
      // Creator columns are appended at the end, so only the leading columns are
      // stable: records saved before them still open the same detail panel.
      const sameCore = (header, width) => columns.length >= width
        && header.slice(0, width).every((name, index) => columns[index] === name)
      if (sameCore(t('csvKeywordHeader').split(','), CSV_VIDEO_FIELDS.keyword.length)) return CSV_VIDEO_FIELDS.keyword
      if (sameCore(t('csvLinkHeader').split(','), CSV_VIDEO_FIELDS.link.length)) return CSV_VIDEO_FIELDS.link
      return null
    }

    /**
     * Rebuild the detail view from one saved history row, so a history record
     * opens the same panel as a fresh result without calling the gateway again.
     * @param {Function} t - locale lookup.
     * @param {string[]} columns - saved CSV header.
     * @param {string[]} row - saved CSV row.
     * @returns {object|null} detail data, or null for comment records.
     */
    function detailFromCsvRow(t, columns, row) {
      const fields = csvVideoFields(t, columns)
      if (fields === null) return null
      const value = name => {
        const index = fields.indexOf(name)
        return index < 0 ? '' : (row[index] ?? '')
      }
      const awemeId = String(value('awemeId'))
      if (awemeId === '') return null
      const elapsedRaw = String(value('elapsed'))
      return {
        awemeId,
        title: String(value('title')) || t('untitled'),
        author: String(value('author')) || '—',
        url: String(value('url')) || `https://www.douyin.com/video/${awemeId}`,
        coverUrl: '',
        published: String(value('published')),
        elapsed: elapsedRaw !== '' && Number.isFinite(Number(elapsedRaw)) ? fmtHours(Number(elapsedRaw), t) : elapsedRaw,
        capturedAt: String(value('capturedAt')),
        stats: [
          [t('play'), value('play')],
          [t('like'), value('like')],
          [t('comment'), value('comment')],
          [t('collect'), value('collect')],
          [t('share'), value('share')],
          [t('follower'), value('followers')],
        ],
        hashtags: String(value('hashtags')).split(/\s+/).filter(tag => tag.startsWith('#')).map(tag => tag.slice(1)),
        comments: undefined,
      }
    }

    /** Row props that open the detail panel on click, Enter and Space. */
    function openDetailProps(t, open, label) {
      return {
        role: 'button', tabIndex: 0, title: t('detailHint'),
        'aria-label': `${t('detailHint')}: ${label}`,
        onClick: () => open(),
        onKeyDown: event => {
          if (event.target !== event.currentTarget) return
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          open()
        },
      }
    }

    /** Read-only detail panel for one video; result rows and history rows both open it. */
    function VideoDetail({ t, detail, onClose }) {
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      const comments = detail.comments
      const overlay = h('div', {
        className: 'dyd-overlay',
        onClick: event => { event.stopPropagation(); onClose() },
      },
      h('div', {
        className: 'dyd-modal dyd-detail', role: 'dialog', 'aria-modal': 'true',
        'aria-label': t('detailTitle'), onClick: event => event.stopPropagation(),
      },
      h('div', { className: 'dyd-modal-head' },
        h('h3', null, t('detailTitle')),
        h(Btn, { size: 'sm', variant: 'ghost', onClick: onClose, 'aria-label': t('close') }, t('close'))),
      h('div', { className: 'dyd-modal-body' },
        h('div', { className: 'dyd-detail-head' },
          detail.coverUrl === ''
            ? h('div', { className: 'dyd-detail-cover dyd-thumb-empty' }, t('placeholder'))
            : h('img', { className: 'dyd-detail-cover', src: detail.coverUrl, alt: '', referrerPolicy: 'no-referrer' }),
          h('div', { className: 'dyd-detail-main' },
            detail.url === ''
              ? h('div', { className: 'dyd-detail-title' }, detail.title)
              : h('a', {
                className: 'dyd-detail-title', href: detail.url, target: '_blank', rel: 'noreferrer', title: t('openOriginal'),
              }, detail.title),
            h('div', { className: 'dyd-detail-meta' },
              h('span', null, `@${detail.author}`),
              detail.published === '' ? null : h('span', null, `${t('publishAt')} ${detail.published}`),
              detail.elapsed === '' ? null : h('span', null, `${t('elapsed')} ${detail.elapsed}`),
              detail.capturedAt === '' ? null : h('span', null, `${t('capturedAt')} ${detail.capturedAt}`),
              h('span', { className: 'dyd-mono' }, `${t('detailAwemeId')} ${detail.awemeId}`)),
            detail.hashtags.length === 0
              ? null
              : h('div', { className: 'dyd-tags' }, detail.hashtags.map(tag => h('span', { key: tag, className: 'dyd-tag' }, `#${tag}`))))),
        h('div', { className: 'dyd-detail-stats' },
          detail.stats.map(([label, value]) => h(Stat, { key: label, label, value: detailNumber(value) }))),
        h(ProfileCard, { t, profile: detail.profile }),
        comments === undefined
          ? null
          : h('div', { className: 'dyd-detail-comments' },
            h('div', { className: 'dyd-muted' }, `${t('detailComments')} · ${t('mainComments')} ${comments.length}${detail.commentsTotal > 0 ? ` · ${t('totalComments')} ${fmtExact(detail.commentsTotal)}` : ''}`),
            comments.length === 0
              ? h('div', { className: 'dyd-muted' }, t('commentsEmpty'))
              : h('div', null,
                h(CommentThreads, { t, threads: comments, maxThreads: 20, maxReplies: 10 }),
                comments.length > 20 || comments.some(thread => (thread.replies ?? []).length > 10)
                  ? h('div', { className: 'dyd-muted' }, t('previewLimitFull').replace('{threads}', '20').replace('{replies}', '10'))
                  : null)),
        detail.url === ''
          ? null
          : h('div', { className: 'dyd-inline-actions' },
            h('a', {
              className: 'dyd-btn dyd-btn-sm', href: detail.url, target: '_blank', rel: 'noreferrer',
            }, h(Icon, { name: 'external', size: 14 }), t('openOriginal'))))))
      return createPortal === null ? overlay : createPortal(overlay, document.body)
    }

    // ---------- keyword tab ----------

    function KeywordTab({ t, notify, authorReady = true }) {
      const [keyword, setKeyword] = useState('')
      const [sortType, setSortType] = useState('0')
      const [publishTime, setPublishTime] = useState('0')
      const [count, setCount] = useState('50')
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const [result, setResult] = useState(null)
      const [withComments, setWithComments] = useState(false)
      const [withProfiles, setWithProfiles] = useState(false)
      const [commentsLoading, setCommentsLoading] = useState(false)
      const [profilesLoading, setProfilesLoading] = useState(false)
      const [detailItem, setDetailItem] = useState(null)
      const [commentsProgress, setCommentsProgress] = useState({ done: 0, total: 0 })
      const [profilesProgress, setProfilesProgress] = useState({ done: 0, total: 0 })
      const commentCollector = useRef(null)
      const profileCollector = useRef(null)
      const history = useExportHistory('keyword')

      const persistHistory = async ({ kind, title, summary, filename, rows, sheets }) => {
        if (rows === 0) return
        try {
          const saved = await saveExportHistory({ kind, title, summary, filename, sheets })
          if (saved.ok === false) notify(t('historyTooLarge'), 'error')
          else void history.reload()
        } catch (cause) {
          notify(`${t('historySaveFailed')}: ${cause.message}`, 'error')
        }
      }

      const applyComment = (index, data) => {
        setResult(current => {
          if (current === null) return current
          const item = current.items[index]
          if (item === undefined) return current
          const next = { ...item }
          if (data.error !== undefined) {
            next.commentsError = data.error
          } else {
            next.comments = data.threads ?? []
            next.commentsTotal = data.total ?? 0
            next.commentsMainTruncated = data.mainTruncated === true
            next.commentsRepliesTruncated = data.repliesTruncated === true
            next.commentsTruncated = next.commentsMainTruncated || next.commentsRepliesTruncated
            next.commentsError = null
          }
          const items = current.items.slice()
          items[index] = next
          return { ...current, items }
        })
      }

      const runComments = async (items, keywordValue) => {
        const controller = new AbortController()
        commentCollector.current = controller
        setCommentsLoading(true)
        setCommentsProgress({ done: 0, total: items.length })
        let collected = []
        try {
          collected = await collectCommentsForItems({
            items: items.map(item => ({ target: item.awemeUrl || item.awemeId })),
            signal: controller.signal,
            onProgress: (done, total) => setCommentsProgress({ done, total }),
            onItem: applyComment,
          })
        } finally {
          if (commentCollector.current === controller) commentCollector.current = null
          setCommentsLoading(false)
        }
        const merged = items.map((item, index) => {
          const data = collected[index]
          if (data === undefined) return item
          if (data.error !== undefined) return { ...item, commentsError: data.error }
          return {
            ...item,
            comments: data.threads ?? [],
            commentsTotal: data.total ?? 0,
            commentsMainTruncated: data.mainTruncated === true,
            commentsRepliesTruncated: data.repliesTruncated === true,
            commentsTruncated: data.mainTruncated === true || data.repliesTruncated === true,
            commentsError: null,
          }
        })
        if (controller.signal.aborted) notify(t('stoppedComments'), 'error')
        else notify(t('commentsDone'), 'success')
        return merged
      }

      const stopComments = () => { commentCollector.current?.abort() }

      /** Read the creator profile of every result author, then save the creator sheet. */
      const runProfiles = async (items, keywordValue) => {
        const controller = new AbortController()
        profileCollector.current = controller
        setProfilesLoading(true)
        setProfilesProgress({ done: 0, total: 0 })
        let collected = new Map()
        let fatal = ''
        try {
          collected = await collectProfilesForItems({
            items,
            signal: controller.signal,
            onProgress: (done, total) => setProfilesProgress({ done, total }),
            onApply: entries => {
              setResult(current => current === null
                ? current
                : { ...current, items: applyProfilesToItems(current.items, entries) })
            },
          })
        } catch (cause) {
          fatal = cause.message
        } finally {
          if (profileCollector.current === controller) profileCollector.current = null
          setProfilesLoading(false)
        }
        if (fatal !== '') { notify(fatal, 'error'); return items }
        const merged = applyProfilesToItems(items, collected)
        const read = creatorCount(merged)
        if (controller.signal.aborted) notify(t('stoppedProfiles'), 'error')
        else if (read === 0) notify(t('profilesEmpty'), 'error')
        else if (read < new Set(items.map(item => item.secUid).filter(Boolean)).size) {
          notify(`${t('profilesFailed')}: ${read}`, 'error')
        } else if (withComments !== true) notify(t('profilesDone'), 'success')
        return merged
      }

      const stopProfiles = () => { profileCollector.current?.abort() }

      /**
       * The two sheets every fetch page exports: video rows (creator columns
       * included) and the comment rows collected for those videos.
       * @param {object[]} items - keyword results.
       * @param {string} keywordValue - query used for the file name.
       */
      const workbookSheets = (items, keywordValue) => {
        const video = keywordCsv(t, items, keywordValue)
        const source = item => item.awemeUrl || `https://www.douyin.com/video/${item.awemeId}`
        return {
          video,
          sheets: [
            { name: t('sheetVideos'), csv: video.content },
            commentSheet(t, items, source),
          ],
        }
      }

      const runSearch = async () => {
        if (loading || commentsLoading || profilesLoading) return
        const nextKeyword = keyword.trim()
        if (nextKeyword === '') return
        setLoading(true); setError(''); setResult(null)
        setCommentsProgress({ done: 0, total: 0 })
        setProfilesProgress({ done: 0, total: 0 })
        try {
          const body = await request('/search', {
            method: 'POST',
            body: JSON.stringify({
              keyword: nextKeyword,
              sortType,
              publishTime,
              count: Number(count),
              enrich: true,
            }),
          })
          setResult(body)
          setLoading(false)
          let items = body.items
          if (withProfiles && items.length > 0) items = (await runProfiles(items, body.keyword)) ?? items
          if (withComments && items.length > 0) items = (await runComments(items, body.keyword)) ?? items
          if (items.length > 0) {
            const { video, sheets } = workbookSheets(items, body.keyword)
            const mains = items.reduce((sum, item) => sum + (item.comments ?? []).length, 0)
            const replies = items.reduce((sum, item) => sum + (item.comments ?? []).reduce((n, thread) => n + (thread.replies ?? []).length, 0), 0)
            const creators = creatorCount(items)
            const parts = [`${items.length} 条视频`]
            if (mains > 0) parts.push(`评论 ${mains}${replies > 0 ? `+${replies}` : ''}`)
            if (creators > 0) parts.push(`达人 ${creators}`)
            await persistHistory({
              kind: 'keyword',
              title: `关键词：${body.keyword}`,
              summary: parts.join(' · '),
              filename: video.filename,
              rows: video.rows,
              sheets,
            })
          }
        } catch (cause) {
          setError(cause.message)
          setLoading(false)
        }
      }

      const exportResult = () => {
        const items = result?.items ?? []
        if (items.length === 0) { notify(t('noExport'), 'error'); return }
        const { video, sheets } = workbookSheets(items, result?.keyword ?? keyword)
        void downloadSheets(video.filename, sheets)
          .then(() => notify(t('exported').replace('{n}', String(video.rows))))
          .catch(cause => notify(cause.message, 'error'))
      }

      const clearHistory = async () => {
        if (!confirm(t('historyClearConfirm'))) return
        try {
          await request('/export-history/clear', { method: 'POST', body: JSON.stringify({ scope: 'keyword' }) })
          await history.reload()
        } catch (cause) { notify(cause.message, 'error') }
      }

      const exportHistoryItem = item => {
        downloadFromApi(`/export-history/export?id=${item.id}`).catch(cause => notify(cause.message, 'error'))
      }

      const filtering = loading || commentsLoading || profilesLoading
      const collecting = profilesLoading || commentsLoading
      const activeProgress = profilesLoading ? profilesProgress : commentsProgress

      return h('div', { className: 'dyd-stack' },
        h('div', { className: 'dyd-search-card' },
          h('div', { className: 'dyd-search-line' },
            h('div', { className: 'dyd-search-input' },
              h(Icon, { name: 'search' }),
              h('input', {
                value: keyword, placeholder: t('searchPlaceholder'), disabled: filtering,
                onChange: event => setKeyword(event.target.value),
                onKeyDown: event => { if (event.nativeEvent?.isComposing === true) return; if (event.key === 'Enter') void runSearch() },
                'aria-label': t('keyword'),
              })),
            h(Btn, { variant: 'primary', busy: loading, disabled: commentsLoading || profilesLoading, onClick: runSearch },
              loading
                ? t('searching')
                : profilesLoading ? t('collectingProfiles') : commentsLoading ? t('collectingComments') : t('search'))),
          h('div', { className: 'dyd-search-filters' },
            h('label', null, h('span', null, t('sort')),
              h('select', { value: sortType, disabled: filtering, onChange: event => setSortType(event.target.value) },
                h('option', { value: '0' }, t('sortGeneral')),
                h('option', { value: '1' }, t('sortLikes')),
                h('option', { value: '2' }, t('sortLatest')))),
            h('label', null, h('span', null, t('publish')),
              h('select', { value: publishTime, disabled: filtering, onChange: event => setPublishTime(event.target.value) },
                h('option', { value: '0' }, t('publishAll')),
                h('option', { value: '1' }, t('publishDay')),
                h('option', { value: '7' }, t('publishWeek')),
                h('option', { value: '180' }, t('publishHalfYear')))),
            h('label', null, h('span', null, t('count')),
              h('select', { value: count, disabled: filtering, onChange: event => setCount(event.target.value) },
                [10, 20, 30, 50, 100, 200, 500, 1000].map(n => h('option', { key: n, value: String(n) }, `${n}`)))),
            h('label', { className: 'dyd-check-inline', title: t('fullCommentsHint') },
              h('input', {
                type: 'checkbox', checked: withComments, disabled: filtering,
                onChange: event => setWithComments(event.target.checked),
              }),
              h('span', null, t('withFullComments'))),
            h('label', { className: 'dyd-check-inline', title: t('profilesHint') },
              h('input', {
                type: 'checkbox', checked: withProfiles, disabled: filtering,
                onChange: event => setWithProfiles(event.target.checked),
              }),
              h('span', null, t('withProfiles')))),
          h('div', { className: 'dyd-field-hint dyd-search-hint' }, t('searchHint')),
          withComments ? h('div', { className: 'dyd-field-hint dyd-search-hint' }, t('fullCommentsHint')) : null,
          withProfiles ? h('div', { className: 'dyd-field-hint dyd-search-hint' }, t('profilesHint')) : null,
          withProfiles && !authorReady ? h('div', { className: 'dyd-field-hint dyd-search-hint dyd-hint-warn' }, t('profilesNeedKey')) : null,
          error === '' ? null : h('div', { className: 'dyd-error' }, error)),
        result === null
          ? (loading ? h('div', { className: 'dyd-loading' }, h(Spinner), t('loading')) : h(Empty, null, t('noResults')))
          : h('div', { className: 'dyd-stack' },
            h('div', { className: 'dyd-section-head' },
              h('div', { className: 'dyd-inline-actions' },
                h('h3', null, t('results')),
                h('span', { className: 'dyd-muted' }, t('resultCount').replace('{n}', String(result.total)))),
              h('div', { className: 'dyd-inline-actions' },
                h(Btn, { size: 'sm', variant: 'ghost', disabled: collecting, onClick: exportResult, title: t('exportSheetsHint') },
                  h(Icon, { name: 'download', size: 14 }), t('exportCsv')))),
            collecting || activeProgress.total > 0
              ? h('div', { className: 'dyd-collect-bar' },
                profilesLoading
                  ? h(Btn, { size: 'sm', variant: 'danger', onClick: stopProfiles }, t('stopProfiles'))
                  : commentsLoading ? h(Btn, { size: 'sm', variant: 'danger', onClick: stopComments }, t('stopComments')) : null,
                h('span', { className: 'dyd-muted' },
                  (profilesLoading ? t('profilesProgress') : t('commentsProgress'))
                    .replace('{done}', String(activeProgress.done)).replace('{total}', String(activeProgress.total))))
              : null,
            collecting
              ? h('div', { className: 'dyd-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': activeProgress.total === 0 ? 0 : Math.round(activeProgress.done / activeProgress.total * 100) },
                h('div', { className: 'dyd-progress-bar', style: { width: `${activeProgress.total === 0 ? 0 : Math.round(activeProgress.done / activeProgress.total * 100)}%` } }))
              : null,
            result.items.length === 0
              ? h(Empty, null, t('noMatches'))
              : h('div', { className: 'dyd-results' }, result.items.map((item, index) => h('div', {
                key: item.awemeId, className: 'dyd-result dyd-result-clickable',
                ...openDetailProps(t, () => setDetailItem(item), item.desc || t('untitled')),
              },
                h('div', { className: 'dyd-rank' }, String(index + 1).padStart(2, '0')),
                !item.coverUrl
                  ? h('div', { className: 'dyd-thumb dyd-thumb-empty' }, t('placeholder'))
                  : h('img', { className: 'dyd-thumb', src: item.coverUrl, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }),
                h('div', { className: 'dyd-result-main' },
                  h('a', {
                    className: 'dyd-result-title', href: item.awemeUrl || `https://www.douyin.com/video/${item.awemeId}`,
                    target: '_blank', rel: 'noreferrer', title: t('openOriginal'),
                    onClick: event => event.stopPropagation(),
                  }, item.desc || t('untitled')),
                  h('div', { className: 'dyd-result-meta' },
                    h('span', null, `@${item.nickname || '—'}`),
                    h('span', null, fmtDate(item.createTime)),
                    h('span', { className: 'dyd-tags' }, (item.hashtags ?? []).slice(0, 3).map(tag => h('span', { key: tag, className: 'dyd-tag' }, `#${tag}`)))),
                  h('div', { className: 'dyd-result-stats' },
                    h('span', null, `${t('play')} ${item.playCount > 0 ? fmtCount(item.playCount) : t('unknown')}`),
                    h('span', null, `${t('like')} ${fmtCount(item.diggCount)}`),
                    h('span', null, `${t('comment')} ${fmtCount(item.commentCount)}`),
                    h('span', null, `${t('collect')} ${fmtCount(item.collectCount)}`),
                    h('span', null, `${t('share')} ${fmtCount(item.shareCount)}`)),
                  h(ProfileLine, { t, profile: item.profile, error: item.profileError }),
                  item.comments !== undefined
                    ? (item.comments.length === 0
                      ? h('div', { className: 'dyd-muted' }, t('commentsEmpty'))
                      : h(CommentSummary, {
                        t, threads: item.comments, total: item.commentsTotal, truncated: item.commentsTruncated, error: item.commentsError,
                      }))
                    : item.commentsError
                      ? h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${item.commentsError}`)
                      : null))))),
        h(HistoryPanel, { t, history, onClear: clearHistory, onExport: exportHistoryItem }),
        detailItem === null
          ? null
          : h(VideoDetail, {
            t,
            detail: detailFromVideo(t, detailItem),
            onClose: () => setDetailItem(null),
          }))
    }

    // ---------- link tab ----------

    function LinkResultRow({ t, item, index, onOpen }) {
      if (item.ok !== true) {
        return h('div', { className: 'dyd-result dyd-result-error' },
          h('div', { className: 'dyd-rank' }, String(index + 1).padStart(2, '0')),
          h('div', { className: 'dyd-error dyd-error-sm' },
            h('div', { className: 'dyd-error-reason' }, `${t('readFailed')}: ${item.error}`),
            h('div', { className: 'dyd-error-target' }, item.target)))
      }
      const video = item.video
      return h('div', {
        className: 'dyd-result dyd-result-clickable',
        ...openDetailProps(t, onOpen, video.desc || t('untitled')),
      },
        h('div', { className: 'dyd-rank' }, String(index + 1).padStart(2, '0')),
        !video.coverUrl
          ? h('div', { className: 'dyd-thumb dyd-thumb-empty' }, t('placeholder'))
          : h('img', { className: 'dyd-thumb', src: video.coverUrl, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }),
        h('div', { className: 'dyd-result-main' },
          h('a', {
            className: 'dyd-result-title', href: video.awemeUrl, target: '_blank', rel: 'noreferrer', title: t('openOriginal'),
            onClick: event => event.stopPropagation(),
          }, video.desc || t('untitled')),
          h('div', { className: 'dyd-result-meta' },
            h('span', null, `@${video.nickname || '—'}`),
            h('span', null, fmtDate(video.createTime)),
            h('span', null, `${t('follower')} ${fmtCount(video.followerCount)}`),
            h('span', null, `${t('elapsed')} ${fmtHours(video.elapsedHours, t)}`)),
          h('div', { className: 'dyd-result-stats' },
            h('span', null, `${t('play')} ${fmtCount(video.playCount)}`),
            h('span', null, `${t('like')} ${fmtCount(video.diggCount)}`),
            h('span', null, `${t('comment')} ${fmtCount(video.commentCount)}`),
            h('span', null, `${t('collect')} ${fmtCount(video.collectCount)}`),
            h('span', null, `${t('share')} ${fmtCount(video.shareCount)}`)),
          h(ProfileLine, { t, profile: item.profile, error: item.profileError }),
          item.comments !== undefined
            ? (item.comments.length === 0
              ? h('div', { className: 'dyd-muted' }, t('commentsEmpty'))
              : h(CommentSummary, {
                t, threads: item.comments, total: item.commentsTotal, truncated: item.commentsTruncated, error: item.commentsError,
              }))
            : item.commentsError
              ? h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${item.commentsError}`)
              : null))
    }

    function LinkTab({ t, notify, authorReady = true }) {
      const [text, setText] = useState('')
      const [loading, setLoading] = useState(false)
      const [phase, setPhase] = useState('read')
      const [progress, setProgress] = useState({ done: 0, total: 0 })
      const [commentsProgress, setCommentsProgress] = useState({ done: 0, total: 0 })
      const [profilesProgress, setProfilesProgress] = useState({ done: 0, total: 0 })
      const [withComments, setWithComments] = useState(false)
      const [withProfiles, setWithProfiles] = useState(false)
      const [results, setResults] = useState(null)
      const [error, setError] = useState('')
      const [importing, setImporting] = useState(false)
      const [importError, setImportError] = useState('')
      const [imported, setImported] = useState(null)
      const fileInput = useRef(null)
      const collector = useRef(null)
      const [detailVideo, setDetailVideo] = useState(null)

      const detected = extractTargets(text, 5000)
      const targets = detected.slice(0, 200)
      const list = (results ?? []).filter(Boolean)
      const succeeded = list.filter(item => item.ok === true)
      const activeProgress = phase === 'comments' ? commentsProgress : phase === 'profiles' ? profilesProgress : progress
      const activeLabel = phase === 'comments' ? 'commentsProgress' : phase === 'profiles' ? 'profilesProgress' : 'progress'
      const history = useExportHistory('link')

      const persistHistory = async ({ kind, title, summary, filename, rows, sheets }) => {
        if (rows === 0) return
        try {
          const saved = await saveExportHistory({ kind, title, summary, filename, sheets })
          if (saved.ok === false) notify(t('historyTooLarge'), 'error')
          else void history.reload()
        } catch (cause) {
          notify(`${t('historySaveFailed')}: ${cause.message}`, 'error')
        }
      }

      /** The two sheets a link run exports: video rows plus the comment rows. */
      const workbookSheets = items => {
        const video = linkCsv(t, items)
        return {
          video,
          sheets: [
            { name: t('sheetVideos'), csv: video.content },
            commentSheet(t, items, item => item.target || item.video?.awemeUrl || ''),
          ],
        }
      }

      const pickFile = async event => {
        const input = event.target
        const file = input.files?.[0]
        if (file === undefined) return
        setImporting(true); setImportError(''); setImported(null)
        try {
          const response = await fetch(`${API}/import-videos`, {
            method: 'POST',
            headers: { 'x-filename': encodeURIComponent(file.name) },
            body: await file.arrayBuffer(),
          })
          const bodyText = await response.text()
          let body = null
          try { body = bodyText === '' ? null : JSON.parse(bodyText) } catch { body = null }
          if (!response.ok || body === null) throw new Error(body?.error ?? `HTTP ${response.status}`)
          const items = extractTargets((body.targets ?? []).join('\n'))
          setImported({ ...body, count: items.length, total: body.count, name: file.name })
          setText(items.join('\n'))
        } catch (cause) { setImportError(cause.message) } finally {
          setImporting(false)
          input.value = ''
        }
      }

      const load = async () => {
        const items = extractTargets(text)
        if (items.length === 0) { setError(t('linksEmpty')); return }
        const controller = new AbortController()
        collector.current = controller
        const signal = controller.signal
        setError(''); setLoading(true); setResults(null); setPhase('read')
        setProgress({ done: 0, total: items.length })
        setCommentsProgress({ done: 0, total: 0 })
        setProfilesProgress({ done: 0, total: 0 })
        const output = new Array(items.length)
        let next = 0
        let done = 0
        const worker = async () => {
          while (next < items.length && signal.aborted !== true) {
            const index = next++
            const target = items[index]
            try {
              const data = await request(`/video?target=${encodeURIComponent(target)}&capture=1`, { signal })
              output[index] = { target, ok: true, video: data.video, capturedAt: Date.now() }
            } catch (cause) {
              if (signal.aborted) break
              output[index] = { target, ok: false, error: cause.message }
            }
            done++
            setProgress({ done, total: items.length })
            setResults(output.slice())
          }
        }
        await Promise.all([worker(), worker()])
        const okIndexes = []
        output.forEach((item, index) => { if (item?.ok === true) okIndexes.push(index) })
        /** Save whatever has been read so far, including a stopped run. */
        const saveRun = async () => {
          const filled = output.filter(entry => entry !== undefined)
          if (filled.length === 0) return
          const { video, sheets } = workbookSheets(filled)
          const okCount = filled.filter(item => item.ok === true).length
          const mains = filled.reduce((sum, item) => sum + (item.comments ?? []).length, 0)
          const replies = filled.reduce((sum, item) => sum + (item.comments ?? []).reduce((n, thread) => n + (thread.replies ?? []).length, 0), 0)
          const creators = creatorCount(filled)
          const parts = [`成功 ${okCount} / ${items.length} 条链接`]
          if (mains > 0) parts.push(`评论 ${mains}${replies > 0 ? `+${replies}` : ''}`)
          if (creators > 0) parts.push(`达人 ${creators}`)
          await persistHistory({
            kind: 'link',
            title: `链接取数 · ${okCount} 条`,
            summary: parts.join(' · '),
            filename: video.filename,
            rows: video.rows,
            sheets,
          })
        }
        if (signal.aborted) {
          if (collector.current === controller) collector.current = null
          await saveRun()
          setLoading(false)
          notify(t('stoppedRead'), 'error')
          return
        }
        if (withProfiles && okIndexes.length > 0) {
          setPhase('profiles')
          setProfilesProgress({ done: 0, total: 0 })
          let fatal = ''
          try {
            await collectProfilesForItems({
              items: okIndexes.map(index => output[index]),
              signal,
              onProgress: (count, total) => setProfilesProgress({ done: count, total }),
              onApply: entries => {
                for (const index of okIndexes) {
                  const entry = entries.get(itemSecUid(output[index] ?? {}))
                  if (entry === undefined) continue
                  output[index] = entry.profile === undefined
                    ? { ...output[index], profile: undefined, profileError: entry.error ?? '未知错误' }
                    : { ...output[index], profile: entry.profile, profileError: null }
                }
                setResults(output.slice())
              },
            })
          } catch (cause) {
            fatal = cause.message
          }
          if (fatal !== '') notify(fatal, 'error')
        }
        if (withComments && okIndexes.length > 0) {
          setPhase('comments')
          setCommentsProgress({ done: 0, total: okIndexes.length })
          await collectCommentsForItems({
            items: okIndexes.map(index => ({ target: output[index].target })),
            signal,
            onProgress: (count, total) => setCommentsProgress({ done: count, total }),
            onItem: (commentIndex, data) => {
              const outputIndex = okIndexes[commentIndex]
              const current = output[outputIndex]
              if (current === undefined) return
              const nextItem = { ...current }
              if (data.error !== undefined) {
                nextItem.commentsError = data.error
              } else {
                nextItem.comments = data.threads ?? []
                nextItem.commentsTotal = data.total ?? 0
                nextItem.commentsMainTruncated = data.mainTruncated === true
                nextItem.commentsRepliesTruncated = data.repliesTruncated === true
                nextItem.commentsTruncated = nextItem.commentsMainTruncated || nextItem.commentsRepliesTruncated
                nextItem.commentsError = null
              }
              output[outputIndex] = nextItem
              setResults(output.slice())
            },
          })
        }
        await saveRun()
        if (collector.current === controller) collector.current = null
        setLoading(false)
        if (signal.aborted) { notify(t('stoppedRead'), 'error'); return }
        const succeededCount = output.filter(item => item?.ok === true).length
        notify(t('readDone'), succeededCount > 0 ? 'success' : 'error')
      }

      const stop = () => {
        collector.current?.abort()
      }

      const exportAll = () => {
        if (list.length === 0) { notify(t('noExport'), 'error'); return }
        const { video, sheets } = workbookSheets(list)
        void downloadSheets(video.filename, sheets)
          .then(() => notify(t('exported').replace('{n}', String(video.rows))))
          .catch(cause => notify(cause.message, 'error'))
      }

      const clearHistory = async () => {
        if (!confirm(t('historyClearConfirm'))) return
        try {
          await request('/export-history/clear', { method: 'POST', body: JSON.stringify({ scope: 'link' }) })
          await history.reload()
        } catch (cause) { notify(cause.message, 'error') }
      }

      const exportHistoryItem = item => {
        downloadFromApi(`/export-history/export?id=${item.id}`).catch(cause => notify(cause.message, 'error'))
      }

      return h('div', { className: 'dyd-stack' },
        h('div', { className: 'dyd-section' },
          h('div', { className: 'dyd-section-head' },
            h('div', null, h('h3', null, t('linkBatchTitle')), h('span', { className: 'dyd-muted' }, t('linkBatchHint')))),
          h('label', { className: 'dyd-field dyd-field-wide' },
            h('span', { className: 'dyd-field-label' }, t('linksLabel')),
            h('textarea', {
              className: 'dyd-links-input', value: text, placeholder: t('linksPlaceholder'),
              disabled: loading,
              onChange: event => setText(event.target.value),
              'aria-label': t('linksLabel'),
            })),
          h('div', { className: 'dyd-links-meta' },
            h('span', { className: 'dyd-muted' }, `${t('linksCount').replace('{n}', String(targets.length))}${detected.length > 200 ? ` · ${t('linksTruncated').replace('{total}', String(detected.length))}` : ''}`),
            h('input', {
              ref: fileInput, type: 'file', accept: '.xlsx,.csv', style: { display: 'none' },
              onChange: pickFile, 'aria-label': t('chooseFile'),
            }),
            h(Btn, { size: 'sm', busy: importing, disabled: loading, onClick: () => fileInput.current?.click() }, importing ? t('loading') : t('chooseFile')),
            h('span', { className: 'dyd-muted' }, imported === null
              ? t('fileHint')
              : `${t('fileLoaded').replace('{name}', imported.name).replace('{n}', String(imported.count))}${imported.total > imported.count ? ` · ${t('fileTruncated').replace('{total}', String(imported.total))}` : ''}`)),
          importError === '' ? null : h('div', { className: 'dyd-error' }, `${t('fileError')}: ${importError}`),
          h('div', { className: 'dyd-options' },
            h('label', { className: 'dyd-check-inline', title: t('fullCommentsHint') },
              h('input', {
                type: 'checkbox', checked: withComments, disabled: loading,
                onChange: event => setWithComments(event.target.checked),
              }),
              h('span', null, t('withFullComments'))),
            h('label', { className: 'dyd-check-inline', title: t('profilesHint') },
              h('input', {
                type: 'checkbox', checked: withProfiles, disabled: loading,
                onChange: event => setWithProfiles(event.target.checked),
              }),
              h('span', null, t('withProfiles')))),
          withComments ? h('div', { className: 'dyd-field-hint' }, t('fullCommentsHint')) : null,
          withProfiles ? h('div', { className: 'dyd-field-hint' }, t('profilesHint')) : null,
          withProfiles && !authorReady ? h('div', { className: 'dyd-field-hint dyd-hint-warn' }, t('profilesNeedKey')) : null,
          targets.length === 0 ? null : h('div', { className: 'dyd-field-hint' }, t('readEstimate').replace('{links}', String(targets.length))),
          h('div', { className: 'dyd-collect-bar' },
            h(Btn, { variant: 'primary', busy: loading, disabled: targets.length === 0, onClick: load },
              loading
                ? (phase === 'comments' ? t('collectingComments') : phase === 'profiles' ? t('collectingProfiles') : t('reading'))
                : t('startRead')),
            loading ? h(Btn, { size: 'sm', variant: 'danger', onClick: stop }, t('stopRead')) : null,
            loading || activeProgress.total > 0
              ? h('span', { className: 'dyd-muted' }, t(activeLabel).replace('{done}', String(activeProgress.done)).replace('{total}', String(activeProgress.total)))
              : null),
          loading
            ? h('div', { className: 'dyd-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': activeProgress.total === 0 ? 0 : Math.round(activeProgress.done / activeProgress.total * 100) },
              h('div', { className: 'dyd-progress-bar', style: { width: `${activeProgress.total === 0 ? 0 : Math.round(activeProgress.done / activeProgress.total * 100)}%` } }))
            : null,
          error === '' ? null : h('div', { className: 'dyd-error' }, error)),
        list.length === 0
          ? h(Empty, null, t('linkEmpty'))
          : h('div', { className: 'dyd-stack' },
            h('div', { className: 'dyd-section-head' },
              h('div', { className: 'dyd-inline-actions' },
                h('h3', null, t('readResults')),
                h('span', { className: 'dyd-muted' }, t('readSummary').replace('{ok}', String(succeeded.length)).replace('{total}', String(list.length)))),
              h('div', { className: 'dyd-inline-actions' },
                h(Btn, { size: 'sm', variant: 'ghost', onClick: exportAll, disabled: loading || list.length === 0, title: t('exportSheetsHint') },
                  h(Icon, { name: 'download', size: 14 }), t('exportCsv')))),
            list.length === 1 && list[0].ok === true
              ? h('div', {
                className: 'dyd-video-card dyd-result-clickable',
                ...openDetailProps(t, () => setDetailVideo(list[0].video), list[0].video.desc || t('untitled')),
              },
                h(VideoHead, { t, video: list[0].video }),
                h(VideoStats, { video: list[0].video, t }),
                h(ProfileLine, { t, profile: list[0].profile, error: list[0].profileError }),
                list[0].comments !== undefined
                  ? (list[0].comments.length === 0
                    ? h('div', { className: 'dyd-muted' }, t('commentsEmpty'))
                    : h(CommentSummary, {
                      t, threads: list[0].comments, total: list[0].commentsTotal, truncated: list[0].commentsTruncated, error: list[0].commentsError,
                    }))
                  : list[0].commentsError
                    ? h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${list[0].commentsError}`)
                    : null)
              : h('div', { className: 'dyd-results' }, list.map((item, index) => h(LinkResultRow, {
                key: `${item.target}-${index}`, t, item, index,
                onOpen: () => setDetailVideo(item.video),
              })))),
        h(HistoryPanel, { t, history, onClear: clearHistory, onExport: exportHistoryItem }),
        detailVideo === null
          ? null
          : h(VideoDetail, {
            t,
            detail: detailFromVideo(t, detailVideo),
            onClose: () => setDetailVideo(null),
          }))
    }

    // ---------- comments tab ----------

    function CommentThreads({ t, threads, maxThreads, maxReplies }) {
      const list = maxThreads === undefined ? threads : threads.slice(0, maxThreads)
      return h('div', { className: 'dyd-comments' }, list.map(thread => {
        const replies = maxReplies === undefined ? (thread.replies ?? []) : (thread.replies ?? []).slice(0, maxReplies)
        return h('div', { key: thread.cid, className: 'dyd-comment' },
          h('div', { className: 'dyd-comment-head' },
            h('strong', null, thread.nickname || t('anonymous')),
            thread.isAuthor ? h(Chip, { tone: 'brand' }, t('authorBadge')) : null,
            h('span', { className: 'dyd-like' }, `♥ ${fmtExact(thread.diggCount)}`),
            thread.ipLabel ? h('span', { className: 'dyd-muted' }, thread.ipLabel) : null,
            h('span', { className: 'dyd-muted' }, fmtDate(thread.createTime))),
          h('p', null, thread.text),
          thread.replyError === undefined || thread.replyError === null
            ? null
            : h('div', { className: 'dyd-error dyd-error-sm' }, `${t('repliesError')}: ${thread.replyError}`),
          replies.length === 0
            ? null
            : h('div', { className: 'dyd-replies' }, replies.map(reply => h('div', { key: reply.cid, className: 'dyd-reply' },
              h('div', { className: 'dyd-reply-head' },
                h('strong', null, reply.nickname || t('anonymous')),
                reply.isAuthor ? h(Chip, { tone: 'brand' }, t('authorBadge')) : null,
                h('span', { className: 'dyd-like' }, `♥ ${fmtExact(reply.diggCount)}`),
                reply.ipLabel ? h('span', { className: 'dyd-muted' }, reply.ipLabel) : null),
              h('p', null, reply.text)))))
      }))
    }

    /** Collapsible comment summary used on the keyword and link result rows. */
    function CommentSummary({ t, threads, total, truncated, error }) {
      const [open, setOpen] = useState(false)
      const list = Array.isArray(threads) ? threads : []
      const replies = list.reduce((sum, thread) => sum + (thread.replies ?? []).length, 0)
      if (list.length === 0) {
        return error === undefined || error === null
          ? null
          : h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${error}`)
      }
      const limited = list.length > 10 || list.some(thread => (thread.replies ?? []).length > 5)
      const label = `${t('mainComments')} ${list.length} · ${t('subComments')} ${replies}`
        + (total > 0 ? ` · ${t('totalComments')} ${fmtExact(total)}` : '')
        + (truncated ? ` · ${t('truncated')}` : '')
        + ` · ${open ? t('collapse') : t('expandComments')}`
      return h('div', { className: 'dyd-comment-preview' },
        h('button', {
          type: 'button', className: 'dyd-comment-toggle', 'aria-expanded': open,
          onClick: event => { event.stopPropagation(); setOpen(value => !value) },
        }, label),
        open
          ? h('div', { className: 'dyd-comment-preview-body' },
            h(CommentThreads, { t, threads: list, maxThreads: 10, maxReplies: 5 }),
            limited ? h('div', { className: 'dyd-muted' }, t('previewLimitFull').replace('{threads}', '10').replace('{replies}', '5')) : null,
            error === undefined || error === null ? null : h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${error}`))
          : null)
    }

    /** Compact creator strip under one result row. */
    function ProfileLine({ t, profile, error }) {
      if (profile === undefined || profile === null) {
        if (error === undefined || error === null || error === '') return null
        return h('div', { className: 'dyd-profile-line dyd-profile-failed' }, `${t('profilesFailed')}: ${error}`)
      }
      const bio = String(profile.signature ?? '').replace(/\s+/g, ' ').trim()
      return h('div', { className: 'dyd-profile-line' },
        profile.avatarUrl ? h('img', {
          className: 'dyd-avatar', src: profile.avatarUrl, alt: t('profileAvatar'), loading: 'lazy', referrerPolicy: 'no-referrer',
        }) : null,
        h('span', { className: 'dyd-profile-name' }, `@${profile.nickname || '—'}`),
        h('span', null, `${t('profileWorks')} ${fmtCount(profile.awemeCount)}`),
        h('span', null, `${t('profileFavorited')} ${fmtCount(profile.totalFavorited)}`),
        h('span', null, `${t('profileFollowing')} ${fmtCount(profile.followingCount)}`),
        bio === '' ? null : h('span', { className: 'dyd-profile-bio', title: profile.signature }, bio),
        profile.homeUrl ? h('a', {
          className: 'dyd-profile-home', href: profile.homeUrl, target: '_blank', rel: 'noreferrer',
          onClick: event => event.stopPropagation(),
        }, t('profileHome')) : null)
    }

    /** Full creator block inside the video detail modal. */
    function ProfileCard({ t, profile }) {
      if (profile === undefined || profile === null) return null
      const bio = String(profile.signature ?? '')
      return h('div', { className: 'dyd-profile-card' },
        h('div', { className: 'dyd-muted' }, t('profileCardTitle')),
        h('div', { className: 'dyd-profile-head' },
          profile.avatarUrl
            ? h('img', { className: 'dyd-avatar-lg', src: profile.avatarUrl, alt: t('profileAvatar'), referrerPolicy: 'no-referrer' })
            : h('div', { className: 'dyd-avatar-lg dyd-thumb-empty' }, t('placeholder')),
          h('div', { className: 'dyd-profile-ident' },
            h('strong', null, profile.nickname || '—'),
            h('div', { className: 'dyd-muted' },
              profile.uniqueId === '' ? null : h('span', { className: 'dyd-mono' }, `${t('profileHandle')} ${profile.uniqueId}`),
              profile.region === '' ? null : h('span', { className: 'dyd-mono' }, ` · ${t('profileRegion')} ${profile.region}`))),
          profile.homeUrl ? h('a', {
            className: 'dyd-btn dyd-btn-sm', href: profile.homeUrl, target: '_blank', rel: 'noreferrer',
          }, t('profileHome')) : null),
        h('div', { className: 'dyd-profile-stats' },
          h(Stat, { label: t('follower'), value: detailNumber(profile.followerCount) }),
          h(Stat, { label: t('profileWorks'), value: detailNumber(profile.awemeCount) }),
          h(Stat, { label: t('profileFavorited'), value: detailNumber(profile.totalFavorited) }),
          h(Stat, { label: t('profileFollowing'), value: detailNumber(profile.followingCount) })),
        bio === '' ? null : h('div', null,
          h('div', { className: 'dyd-muted' }, t('profileBio')),
          h('div', { className: 'dyd-profile-bio-full' }, bio)))
    }

    function CommentLinkCard({ t, item }) {
      const [open, setOpen] = useState(false)
      const video = item.video ?? {}
      const threads = item.threads ?? []
      const replyCount = threads.reduce((sum, thread) => sum + (thread.replies ?? []).length, 0)
      const title = video.desc || item.target
      const href = video.awemeUrl || (video.awemeId ? `https://www.douyin.com/video/${video.awemeId}` : null)
      if (item.ok !== true) {
        return h('div', { className: 'dyd-comment-card dyd-comment-card-error' },
          h('div', { className: 'dyd-comment-card-head' },
            h('div', { className: 'dyd-comment-card-main' },
              h('div', { className: 'dyd-result-title' }, item.target),
              h('div', { className: 'dyd-error dyd-error-sm' }, `${t('collectFailed')}: ${item.error}`))))
      }
      return h('div', { className: 'dyd-comment-card' },
        h('div', { className: 'dyd-comment-card-head' },
          !video.coverUrl
            ? h('div', { className: 'dyd-thumb dyd-thumb-empty' }, t('placeholder'))
            : h('img', { className: 'dyd-thumb', src: video.coverUrl, alt: '', referrerPolicy: 'no-referrer' }),
          h('div', { className: 'dyd-comment-card-main' },
            href === null
              ? h('div', { className: 'dyd-result-title' }, title)
              : h('a', { className: 'dyd-result-title', href, target: '_blank', rel: 'noreferrer', title: t('openOriginal') }, title),
            h('div', { className: 'dyd-result-meta' },
              h('span', null, `@${video.nickname || '—'}`),
              h('span', null, `${t('mainComments')} ${threads.length}`),
              h('span', null, `${t('subComments')} ${replyCount}`),
              h('span', null, `${t('totalComments')} ${item.total > 0 ? fmtExact(item.total) : '—'}`),
              item.mainTruncated || item.repliesTruncated ? h(Chip, { tone: 'warn' }, t('truncated')) : null,
              h('span', { className: 'dyd-mono' }, video.awemeId || item.target))),
          h('div', { className: 'dyd-comment-card-actions' },
            h(Btn, { size: 'sm', disabled: threads.length === 0, onClick: () => setOpen(value => !value) },
              open ? t('collapse') : t('expandComments')))),
        threads.length === 0
          ? h('div', { className: 'dyd-muted dyd-comment-empty' }, t('commentsEmpty'))
          : open
            ? h('div', null,
              h(CommentThreads, { t, threads, maxThreads: 20, maxReplies: 10 }),
              threads.length > 20 || threads.some(thread => (thread.replies ?? []).length > 10)
                ? h('div', { className: 'dyd-muted' }, t('previewLimitFull').replace('{threads}', '20').replace('{replies}', '10'))
                : null)
            : null)
    }

    function CommentsTab({ t, notify }) {
      const [text, setText] = useState('')
      const [maxComments, setMaxComments] = useState('300')
      const [customMax, setCustomMax] = useState('500')
      const [includeReplies, setIncludeReplies] = useState(true)
      const fileInput = useRef(null)
      const [importing, setImporting] = useState(false)
      const [importError, setImportError] = useState('')
      const [imported, setImported] = useState(null)
      const [collecting, setCollecting] = useState(false)
      const [progress, setProgress] = useState({ done: 0, total: 0 })
      const [results, setResults] = useState(null)
      const [error, setError] = useState('')
      const collector = useRef(null)
      const history = useExportHistory('comments')

      const persistHistory = async ({ kind, title, summary, payload }) => {
        if (payload.rows === 0) return
        try {
          const saved = await saveExportHistory({
            kind, title, summary, filename: payload.filename,
            sheets: [{ name: t('sheetComments'), csv: payload.content }],
          })
          if (saved.ok === false) notify(t('historyTooLarge'), 'error')
          else void history.reload()
        } catch (cause) {
          notify(`${t('historySaveFailed')}: ${cause.message}`, 'error')
        }
      }

      const detected = extractTargets(text, 5000)
      const targets = detected.slice(0, 200)
      const effectiveMax = maxComments === 'custom'
        ? Math.min(2000, Math.max(1, Number(customMax) || 300))
        : Number(maxComments)

      const pickFile = async event => {
        const input = event.target
        const file = input.files?.[0]
        if (file === undefined) return
        setImporting(true); setImportError(''); setImported(null)
        try {
          const response = await fetch(`${API}/import-videos`, {
            method: 'POST',
            headers: { 'x-filename': encodeURIComponent(file.name) },
            body: await file.arrayBuffer(),
          })
          const bodyText = await response.text()
          let body = null
          try { body = bodyText === '' ? null : JSON.parse(bodyText) } catch { body = null }
          if (!response.ok || body === null) throw new Error(body?.error ?? `HTTP ${response.status}`)
          const list = extractTargets((body.targets ?? []).join('\n'))
          setImported({ ...body, count: list.length, total: body.count, name: file.name })
          setText(list.join('\n'))
        } catch (cause) { setImportError(cause.message) } finally {
          setImporting(false)
          input.value = ''
        }
      }

      const collect = async () => {
        const list = extractTargets(text)
        if (list.length === 0) { setError(t('linksEmpty')); return }
        const max = effectiveMax
        const controller = new AbortController()
        collector.current = controller
        const signal = controller.signal
        setError(''); setCollecting(true); setResults(null)
        setProgress({ done: 0, total: list.length })
        const output = new Array(list.length)
        let next = 0
        let done = 0
        const worker = async () => {
          while (next < list.length && signal.aborted !== true) {
            const index = next++
            const target = list[index]
            let meta = null
            try {
              meta = await request(`/video?target=${encodeURIComponent(target)}`, { signal })
            } catch { meta = null }
            if (signal.aborted) break
            try {
              const params = `target=${encodeURIComponent(target)}&full=1&maxMainComments=${max}`
                + (includeReplies ? '&maxRepliesPerThread=0&maxRepliesTotal=0' : '&includeReplies=0')
              const bundle = await request(`/comments?${params}`, { signal })
              output[index] = {
                target,
                ok: true,
                video: meta?.video ?? null,
                total: bundle.total,
                threads: bundle.threads,
                fetched: bundle.fetched,
                mainTruncated: bundle.mainTruncated === true,
                repliesTruncated: bundle.repliesTruncated === true,
              }
            } catch (cause) {
              if (signal.aborted) break
              output[index] = { target, ok: false, error: cause.message }
            }
            done++
            setProgress({ done, total: list.length })
            setResults(output.slice())
          }
        }
        await Promise.all([worker(), worker()])
        if (collector.current === controller) collector.current = null
        setCollecting(false)
        const commentItems = output.filter(Boolean).map(item => ({
          target: item.target,
          video: item.video,
          comments: item.threads,
          commentsError: item.ok === false ? item.error : null,
          mainTruncated: item.mainTruncated === true,
        }))
        if (commentItems.length > 0) {
          const collectedOk = output.filter(item => item?.ok === true).length
          void persistHistory({
            kind: 'comments',
            title: `评论采集 · ${commentItems.length} 条链接`,
            summary: `成功 ${collectedOk} / ${commentItems.length} 条链接`,
            payload: commentsCsv(t, commentItems, 'douyin-comments'),
          })
        }
        if (signal.aborted) {
          notify(t('stopped'), 'error')
          return
        }
        const collectedOk = output.filter(item => item?.ok === true).length
        notify(t('collectDone'), collectedOk > 0 ? 'success' : 'error')
      }

      const stop = () => {
        collector.current?.abort()
      }

      const exportComments = () => {
        const items = (results ?? []).filter(Boolean)
        if (items.length === 0) { notify(t('noExport'), 'error'); return }
        const payload = commentsCsv(t, items.map(item => ({
          target: item.target,
          video: item.video,
          comments: item.threads,
          commentsError: item.ok === false ? item.error : null,
          mainTruncated: item.mainTruncated === true,
        })), 'douyin-comments')
        void downloadXlsx(payload.filename, payload.content, t('sheetComments'))
          .then(() => notify(t('exported').replace('{n}', String(payload.rows))))
          .catch(cause => notify(cause.message, 'error'))
      }

      const list = (results ?? []).filter(Boolean)
      const succeeded = list.filter(item => item.ok === true)
      const commentTotal = succeeded.reduce((sum, item) => sum + (item.threads ?? []).length, 0)

      const clearHistory = async () => {
        if (!confirm(t('historyClearConfirm'))) return
        try {
          await request('/export-history/clear', { method: 'POST', body: JSON.stringify({ scope: 'comments' }) })
          await history.reload()
        } catch (cause) { notify(cause.message, 'error') }
      }

      const exportHistoryItem = item => {
        downloadFromApi(`/export-history/export?id=${item.id}`).catch(cause => notify(cause.message, 'error'))
      }

      return h('div', { className: 'dyd-stack' },
        h('div', { className: 'dyd-section' },
          h('div', { className: 'dyd-section-head' },
            h('div', null, h('h3', null, t('commentsTitle')), h('span', { className: 'dyd-muted' }, t('commentsHint')))),
          h('label', { className: 'dyd-field dyd-field-wide' },
            h('span', { className: 'dyd-field-label' }, t('linksLabel')),
            h('textarea', {
              className: 'dyd-links-input', value: text, placeholder: t('linksPlaceholder'),
              disabled: collecting,
              onChange: event => setText(event.target.value),
              'aria-label': t('linksLabel'),
            })),
          h('div', { className: 'dyd-links-meta' },
            h('span', { className: 'dyd-muted' }, `${t('linksCount').replace('{n}', String(targets.length))}${detected.length > 200 ? ` · ${t('linksTruncated').replace('{total}', String(detected.length))}` : ''}`),
            h('input', {
              ref: fileInput, type: 'file', accept: '.xlsx,.csv', style: { display: 'none' },
              onChange: pickFile, 'aria-label': t('chooseFile'),
            }),
            h(Btn, { size: 'sm', busy: importing, disabled: collecting, onClick: () => fileInput.current?.click() }, importing ? t('loading') : t('chooseFile')),
            h('span', { className: 'dyd-muted' }, imported === null
              ? t('fileHint')
              : `${t('fileLoaded').replace('{name}', imported.name).replace('{n}', String(imported.count))}${imported.total > imported.count ? ` · ${t('fileTruncated').replace('{total}', String(imported.total))}` : ''}`)),
          importError === '' ? null : h('div', { className: 'dyd-error' }, `${t('fileError')}: ${importError}`),
          h('div', { className: 'dyd-options' },
            h('label', null, h('span', null, t('maxComments')),
              h('select', { value: maxComments, disabled: collecting, onChange: event => setMaxComments(event.target.value) },
                ['300', '500', '1000', '1500', '2000'].map(value => h('option', { key: value, value }, value)),
                h('option', { value: 'custom' }, t('custom')))),
            maxComments === 'custom'
              ? h('label', null, h('span', null, t('customComments')),
                h('input', {
                  type: 'number', min: 1, max: 2000, value: customMax, disabled: collecting,
                  onChange: event => setCustomMax(event.target.value),
                }))
              : null,
            h('label', { className: 'dyd-check-inline' },
              h('input', { type: 'checkbox', checked: includeReplies, disabled: collecting, onChange: event => setIncludeReplies(event.target.checked) }),
              h('span', null, t('includeReplies')))),
          h('div', { className: 'dyd-field-hint' }, t('maxCommentsHint')),
          h('div', { className: 'dyd-field-hint' }, t('collectEstimate').replace('{links}', String(targets.length)).replace('{max}', String(effectiveMax))),
          h('div', { className: 'dyd-collect-bar' },
            h(Btn, { variant: 'primary', busy: collecting, disabled: targets.length === 0, onClick: collect },
              collecting ? t('collecting') : t('startCollect')),
            collecting ? h(Btn, { size: 'sm', variant: 'danger', onClick: stop }, t('stop')) : null,
            collecting || progress.total > 0
              ? h('span', { className: 'dyd-muted' }, t('progress').replace('{done}', String(progress.done)).replace('{total}', String(progress.total)))
              : null),
          collecting
            ? h('div', { className: 'dyd-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress.total === 0 ? 0 : Math.round(progress.done / progress.total * 100) },
              h('div', { className: 'dyd-progress-bar', style: { width: `${progress.total === 0 ? 0 : Math.round(progress.done / progress.total * 100)}%` } }))
            : null,
          error === '' ? null : h('div', { className: 'dyd-error' }, error)),
        list.length === 0
          ? h(Empty, null, t('noCommentResults'))
          : h('div', { className: 'dyd-stack' },
            h('div', { className: 'dyd-section-head' },
              h('div', { className: 'dyd-inline-actions' },
                h('h3', null, t('commentResults')),
                h('span', { className: 'dyd-muted' }, t('collectSummary')
                  .replace('{ok}', String(succeeded.length))
                  .replace('{total}', String(list.length))
                  .replace('{comments}', String(commentTotal)))),
              h(Btn, { size: 'sm', variant: 'ghost', onClick: exportComments, disabled: collecting },
                h(Icon, { name: 'download', size: 14 }), t('exportComments'))),
            list.map((item, index) => h(CommentLinkCard, { key: `${item.target}-${index}`, t, item }))),
        h(HistoryPanel, { t, history, onClear: clearHistory, onExport: exportHistoryItem }))
    }

    // ---------- settings tab ----------

    function SettingsTab({ t, status, active, notify, refresh }) {
      const settings = status?.settings ?? {}
      const [form, setForm] = useState({
        apiBaseUrl: settings.apiBaseUrl ?? '',
        searchApiKey: '',
        videoApiKey: '',
        commentApiKey: '',
        authorApiKey: '',
      })
      const [saving, setSaving] = useState(false)
      const [saved, setSaved] = useState(false)
      const [test, setTest] = useState(null)
      const [testing, setTesting] = useState(false)
      const [usage, setUsage] = useState(null)
      const [usageLoading, setUsageLoading] = useState(false)
      useEffect(() => {
        setForm(current => ({
          ...current,
          apiBaseUrl: settings.apiBaseUrl ?? '',
        }))
      }, [settings.apiBaseUrl])
      const loadUsage = async () => {
        setUsageLoading(true)
        try { setUsage(await request('/usage')) } catch (cause) { notify(cause.message, 'error') } finally { setUsageLoading(false) }
      }
      useEffect(() => {
        if (active) void loadUsage()
      }, [active, settings.hasSearchKey, settings.hasVideoKey, settings.hasCommentKey, settings.hasAuthorKey])
      const save = async () => {
        setSaving(true); setSaved(false)
        try {
          const payload = { apiBaseUrl: form.apiBaseUrl }
          for (const [field, value] of [
            ['searchApiKey', form.searchApiKey],
            ['videoApiKey', form.videoApiKey],
            ['commentApiKey', form.commentApiKey],
            ['authorApiKey', form.authorApiKey],
          ]) {
            if (String(value).trim() !== '') payload[field] = String(value).trim()
          }
          await request('/settings', { method: 'POST', body: JSON.stringify(payload) })
          setForm(current => ({ ...current, searchApiKey: '', videoApiKey: '', commentApiKey: '', authorApiKey: '' }))
          setSaved(true); await refresh(); if (active) await loadUsage()
        } catch (cause) { notify(cause.message, 'error') } finally { setSaving(false) }
      }
      return h('div', { className: 'dyd-stack' },
        status === null ? h('div', { className: 'dyd-loading' }, h(Spinner), t('loading')) : null,
        h('div', { className: 'dyd-section' },
          h('h3', null, t('settingsTitle')),
          (!settings.hasSearchKey || !settings.hasVideoKey || !settings.hasCommentKey)
            ? h('div', { className: 'dyd-error dyd-error-sm' }, t('keysWarning'))
            : null,
          h('div', { className: 'dyd-form-grid' },
            h(Field, { label: t('apiBase'), wide: true },
              h('input', { value: form.apiBaseUrl, onChange: event => setForm({ ...form, apiBaseUrl: event.target.value }) })),
            h(Field, { label: t('searchKey'), hint: settings.hasSearchKey ? settings.searchKeyPreview : t('keyPlaceholder') },
              h('input', { type: 'password', value: form.searchApiKey, placeholder: settings.searchKeyPreview ?? '', onChange: event => setForm({ ...form, searchApiKey: event.target.value }) })),
            h(Field, { label: t('videoKey'), hint: settings.hasVideoKey ? settings.videoKeyPreview : t('keyPlaceholder') },
              h('input', { type: 'password', value: form.videoApiKey, placeholder: settings.videoKeyPreview ?? '', onChange: event => setForm({ ...form, videoApiKey: event.target.value }) })),
            h(Field, { label: t('commentKey'), hint: settings.hasCommentKey ? settings.commentKeyPreview : t('keyPlaceholder') },
              h('input', { type: 'password', value: form.commentApiKey, placeholder: settings.commentKeyPreview ?? '', onChange: event => setForm({ ...form, commentApiKey: event.target.value }) })),
            h(Field, {
              label: t('authorKey'),
              hint: settings.hasAuthorKey ? `${settings.authorKeyPreview} · ${t('authorKeyHint')}` : t('authorKeyHint'),
            },
            h('input', {
              type: 'password', value: form.authorApiKey, placeholder: settings.authorKeyPreview ?? '',
              onChange: event => setForm({ ...form, authorApiKey: event.target.value }),
            }))),
          h('div', { className: 'dyd-form-actions' },
            h(Btn, { variant: 'primary', busy: saving, onClick: save }, saving ? t('saving') : t('save')),
            h(Btn, {
              busy: testing,
              onClick: async () => {
                setTesting(true)
                try { setTest(await request('/health')) } catch (cause) { setTest({ ok: false, message: cause.message }) } finally { setTesting(false) }
                if (active) await loadUsage()
              },
            }, testing ? t('testing') : t('testConnection')),
            saved ? h('span', { className: 'dyd-success' }, t('saved')) : null),
          test === null ? null : h('div', { className: 'dyd-keys-result' },
            test.keys === undefined || test.keys === null
              ? h('div', { className: test.ok === false ? 'dyd-error dyd-error-sm' : 'dyd-success' }, test.message ?? t('error'))
              : Object.entries(test.keys).map(([name, result]) => h('div', {
                key: name, className: result.ok ? 'dyd-success' : 'dyd-error dyd-error-sm',
              }, `${keyLabel(t, name)}: ${result.ok ? t('connectionOk') : result.message}`)))),
        h('div', { className: 'dyd-section' },
          h('div', { className: 'dyd-section-head' },
            h('div', null, h('h3', null, t('usageTitle')), h('span', { className: 'dyd-muted' }, t('usageHint'))),
            h(Btn, { size: 'sm', busy: usageLoading, onClick: loadUsage }, t('usageRefresh'))),
          usage === null
            ? (usageLoading ? h('div', { className: 'dyd-loading' }, h(Spinner), t('loading')) : h(Empty, null, t('usageRefresh')))
            : h('div', { className: 'dyd-usage-grid' },
              [['search', 'searchKey'], ['video', 'videoKey'], ['comment', 'commentKey'], ['author', 'authorKey']].map(([kind, labelKey]) => {
                const item = usage.keys?.[kind] ?? { configured: false, used: 0, remaining: null, checkedAt: null, error: null }
                return h('div', { key: kind, className: 'dyd-usage-card' },
                  h('div', { className: 'dyd-usage-head' },
                    h('strong', null, t(labelKey)),
                    item.configured ? null : h(Chip, { tone: 'warn' }, t('usageUnconfigured'))),
                  h('div', { className: 'dyd-usage-nums' },
                    h(Stat, { label: t('usageRemaining'), value: item.remaining === null ? '—' : fmtExact(item.remaining) }),
                    h(Stat, { label: t('usageUsed'), value: fmtExact(item.used ?? 0) })),
                  h('div', { className: 'dyd-muted' }, `${t('usageChecked')} ${fmtDate(item.checkedAt)}`),
                  item.error === null || item.error === undefined ? null : h('div', { className: 'dyd-error dyd-error-sm' }, item.error))
              }))),
        h('div', { className: 'dyd-section' },
          h('h3', null, t('storage')),
          h('div', { className: 'dyd-kv' },
            h('span', null, t('dbPath')), h('code', null, status?.dbPath ?? '—')),
          h('div', { className: 'dyd-kv' },
            h('span', null, t('counts')),
            h('code', null, `videos ${status?.counts?.videos ?? 0} · comments ${status?.counts?.comments ?? 0}`)),
          h('div', { className: 'dyd-kv' },
            h('span', null, t('version')), h('code', null, `dsh-plugin-douyin-insight ${status?.version || '—'}`))))
    }

    // ---------- panel ----------

    const CSS = `
.dyd-page { display:flex; width:100%; height:100%; min-width:0; min-height:0; overflow:hidden; background:var(--dsw-alias-bg-base); }
.dyd-page-scroll { flex:1; min-height:0; overflow:auto; scrollbar-gutter:stable; }
.dyd-page-content { max-width:960px; margin:0 auto; padding:28px clamp(24px, 4vw, 48px) 48px; box-sizing:border-box; }
.dyd-page-content { padding-top:calc(28px + var(--dsh-frame-top-clearance, 0px)); }
@media (max-width: 767px) { .dyd-page-content { padding-inline:20px; } }
.dyd-root { display:flex; flex-direction:column; gap:16px; width:100%; color:var(--dsw-alias-label-primary); font-size:13px; line-height:20px; box-sizing:border-box; }
.dyd-root * { box-sizing:border-box; }
.dyd-header { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.dyd-title { margin:0; font-size:20px; line-height:28px; font-weight:500; }
.dyd-subtitle { margin:2px 0 0; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-tabs { display:flex; gap:4px; padding:4px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); }
.dyd-tab { flex:1; border:0; border-radius:7px; padding:7px 10px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; cursor:pointer; white-space:nowrap; }
.dyd-tab:hover { background:var(--dsw-alias-bg-layer-2); }
.dyd-tab.is-active { background:var(--dsw-alias-bg-overlay); color:var(--dsw-alias-label-primary); box-shadow:0 1px 2px rgba(0,0,0,.08); }
.dyd-tab:focus-visible, .dyd-btn:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.dyd-stack { display:flex; flex-direction:column; gap:12px; }
.dyd-search-card, .dyd-section, .dyd-video-card, .dyd-comment-card { border:1px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-layer-1); padding:14px; }
.dyd-search-line { display:flex; gap:8px; }
.dyd-search-input { flex:1; display:flex; align-items:center; gap:8px; padding:0 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-secondary); }
.dyd-search-input:focus-within { border-color:var(--dsw-alias-brand-primary); }
.dyd-search-input input { flex:1; border:0; outline:0; padding:9px 0; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; }
.dyd-search-filters { display:flex; flex-wrap:wrap; gap:10px; margin-top:10px; align-items:center; }
.dyd-search-filters label { display:flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-search-filters select, .dyd-options select { border:1px solid var(--dsw-alias-border-l1); border-radius:6px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:5px 6px; font:inherit; }
.dyd-search-hint { margin-top:8px; }
.dyd-hint-warn { color:var(--dsw-alias-state-warn-primary); }
.dyd-link-hint { margin-top:8px; }
.dyd-check-inline { display:flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-check-inline input { accent-color:var(--dsw-alias-brand-primary); }
.dyd-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; border:1px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font:inherit; cursor:pointer; white-space:nowrap; text-decoration:none; }
.dyd-btn-md { padding:8px 14px; }
.dyd-btn-sm { padding:4px 9px; font-size:12px; }
/* Primary must opt out of the generic hover fill: .dyd-btn:hover outranks .dyd-btn-primary (0,2,0 vs 0,1,0) and would repaint the brand fill with a light surface, leaving white text invisible. */
.dyd-btn:not(.dyd-btn-primary):hover { background:var(--dsw-alias-bg-layer-2); }
.dyd-btn:disabled { opacity:.55; cursor:default; }
.dyd-btn-primary { background:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); color:#fff; }
.dyd-btn-primary:hover { filter:brightness(1.12); }
.dyd-btn-ghost { border-color:transparent; background:transparent; color:var(--dsw-alias-label-secondary); }
.dyd-error { border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color:var(--dsw-alias-state-error-primary); padding:8px 10px; font-size:12px; }
.dyd-error-sm { font-size:11px; }
.dyd-success { color:var(--dsw-alias-state-success-primary); font-size:12px; }
.dyd-empty { border:1px dashed var(--dsw-alias-border-l2); border-radius:12px; padding:24px 14px; text-align:center; color:var(--dsw-alias-label-secondary); }
.dyd-loading { display:flex; align-items:center; gap:8px; color:var(--dsw-alias-label-secondary); padding:10px 0; }
.dyd-spinner { width:14px; height:14px; border:2px solid var(--dsw-alias-border-l2); border-top-color:var(--dsw-alias-brand-primary); border-radius:50%; animation:dyd-spin .8s linear infinite; }
.dyd-spinner-sm { width:11px; height:11px; border-width:1.5px; }
@keyframes dyd-spin { to { transform:rotate(360deg) } }
.dyd-section-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
.dyd-section-head h3 { margin:0; font-size:14px; font-weight:600; }
.dyd-muted { color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:var(--dsw-alias-label-secondary); }
.dyd-results { display:flex; flex-direction:column; gap:8px; }
.dyd-history-panel { margin-top:0; }
.dyd-sheet-tabs { display:flex; flex-wrap:wrap; gap:6px; }
.dyd-history-list { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
.dyd-history-row { display:flex; align-items:center; gap:12px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); padding:9px 11px; }
.dyd-history-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
.dyd-history-head { display:flex; align-items:center; gap:8px; min-width:0; }
.dyd-history-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
.dyd-history-actions { flex:none; }
.dyd-history-main.dyd-history-open { cursor:pointer; border-radius:8px; margin:-6px; padding:6px; }
.dyd-history-main.dyd-history-open:hover { background:var(--dsw-alias-bg-layer-2); }
.dyd-history-main.dyd-history-open:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.dyd-result-clickable { cursor:pointer; }
.dyd-result-clickable:hover { background:var(--dsw-alias-bg-layer-2); }
.dyd-result-clickable:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.dyd-row-open { cursor:pointer; }
.dyd-row-open:hover td { background:var(--dsw-alias-bg-layer-2); }
.dyd-overlay { position:fixed; inset:0; z-index:60; display:flex; align-items:flex-start; justify-content:center; padding:40px 16px; overflow:auto; box-sizing:border-box; background:color-mix(in srgb, #000 45%, transparent); }
.dyd-modal { width:min(1100px, 100%); min-height:0; max-height:calc(100vh - 80px); box-sizing:border-box; display:flex; flex-direction:column; gap:10px; border:1px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-base); padding:16px; box-shadow:0 24px 64px rgba(0,0,0,.3); }
.dyd-modal-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.dyd-modal-head h3 { margin:0; font-size:15px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dyd-modal-body { display:flex; flex-direction:column; gap:8px; min-height:0; }
.dyd-table-wrap { min-height:0; overflow:auto; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; max-height:58vh; }
.dyd-table { border-collapse:collapse; font-size:12px; }
.dyd-table th, .dyd-table td { border-bottom:1px solid var(--dsw-alias-border-l1); padding:6px 10px; text-align:left; white-space:nowrap; max-width:260px; overflow:hidden; text-overflow:ellipsis; }
.dyd-table th { position:sticky; top:0; z-index:1; background:var(--dsw-alias-bg-layer-1); font-weight:600; }
.dyd-table tbody tr:hover td { background:var(--dsw-alias-bg-layer-1); }
.dyd-result { display:flex; align-items:flex-start; gap:10px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); padding:10px; }
.dyd-result-error { border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); }
.dyd-result-error .dyd-error { flex:1; min-width:0; }
.dyd-error-reason { font-weight:500; word-break:break-word; }
.dyd-error-target { margin-top:4px; word-break:break-all; overflow-wrap:anywhere; opacity:.8; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:10px; }
.dyd-rank { width:24px; flex:none; text-align:center; color:var(--dsw-alias-label-secondary); font-variant-numeric:tabular-nums; padding-top:4px; }
.dyd-thumb { width:52px; height:68px; flex:none; border-radius:8px; object-fit:cover; background:var(--dsw-alias-bg-layer-2); }
.dyd-thumb-empty { display:flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-secondary); font-size:10px; }
.dyd-result-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:5px; }
.dyd-result-title { text-decoration:none; color:inherit; font-weight:500; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; word-break:break-word; }
.dyd-result-meta { display:flex; flex-wrap:wrap; gap:8px; color:var(--dsw-alias-label-secondary); font-size:11px; }
.dyd-tags { display:flex; gap:4px; flex-wrap:wrap; }
.dyd-tag { color:var(--dsw-alias-brand-primary); }
.dyd-result-stats { display:flex; flex-wrap:wrap; gap:10px; color:var(--dsw-alias-label-secondary); font-size:11px; font-variant-numeric:tabular-nums; }
.dyd-profile-line { display:flex; flex-wrap:wrap; align-items:center; gap:8px; border-radius:8px; background:var(--dsw-alias-bg-layer-2); padding:5px 8px; color:var(--dsw-alias-label-secondary); font-size:11px; font-variant-numeric:tabular-nums; }
.dyd-profile-line .dyd-profile-name { color:var(--dsw-alias-label-primary); font-weight:500; }
.dyd-profile-failed { color:var(--dsw-alias-state-error-primary); }
.dyd-profile-bio { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:280px; }
.dyd-profile-home { color:var(--dsw-alias-brand-primary); text-decoration:none; }
.dyd-profile-home:hover { text-decoration:underline; }
.dyd-avatar { width:18px; height:18px; border-radius:50%; object-fit:cover; flex:none; background:var(--dsw-alias-bg-base); }
.dyd-profile-card { display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; }
.dyd-profile-head { display:flex; align-items:center; gap:10px; }
.dyd-profile-head .dyd-btn { margin-left:auto; }
.dyd-profile-ident { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.dyd-avatar-lg { width:40px; height:40px; border-radius:50%; object-fit:cover; flex:none; background:var(--dsw-alias-bg-layer-2); }
.dyd-profile-bio-full { white-space:pre-wrap; word-break:break-word; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-profile-stats { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px; }
@media (max-width: 560px) { .dyd-profile-stats { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
.dyd-video-card { display:flex; flex-direction:column; gap:12px; }
.dyd-video-head { display:flex; gap:12px; align-items:flex-start; }
.dyd-cover { width:64px; height:84px; border-radius:9px; object-fit:cover; flex:none; background:var(--dsw-alias-bg-layer-2); }
.dyd-video-headmain { flex:1; min-width:0; display:flex; flex-direction:column; gap:5px; }
.dyd-video-title { text-decoration:none; color:inherit; font-size:14px; font-weight:600; word-break:break-word; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.dyd-video-actions { display:flex; flex-direction:column; gap:5px; flex:none; }
.dyd-stats { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:8px; }
.dyd-modal.dyd-detail { width:min(680px, 100%); }
.dyd-detail-head { display:flex; gap:14px; align-items:flex-start; }
.dyd-detail-cover { width:78px; height:104px; border-radius:10px; object-fit:cover; flex:none; background:var(--dsw-alias-bg-layer-2); }
.dyd-detail-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:6px; }
.dyd-detail-title { margin:0; font-size:15px; line-height:22px; font-weight:600; color:inherit; text-decoration:none; word-break:break-word; }
.dyd-detail-title:hover { text-decoration:underline; }
.dyd-detail-meta { display:flex; flex-wrap:wrap; gap:10px; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-detail-stats { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px; }
.dyd-detail-comments { display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; }
.dyd-modal.dyd-detail .dyd-modal-body { overflow:auto; padding-right:2px; }
@media (min-width: 680px) { .dyd-detail-stats { grid-template-columns:repeat(6, minmax(0, 1fr)); } }
.dyd-stat { display:flex; flex-direction:column; gap:1px; padding:8px; border-radius:8px; background:var(--dsw-alias-bg-layer-2); }
.dyd-stat-label { color:var(--dsw-alias-label-secondary); font-size:11px; }
.dyd-stat-value { font-size:15px; font-weight:600; font-variant-numeric:tabular-nums; }
.dyd-pill-row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.dyd-chip { display:inline-flex; align-items:center; border-radius:999px; padding:2px 8px; font-size:11px; border:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); }
.dyd-chip-brand { color:var(--dsw-alias-brand-primary); border-color:color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent); }
.dyd-chip-warn { color:var(--dsw-alias-state-warn-primary); border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent); }
.dyd-chip-idle { color:var(--dsw-alias-label-secondary); }
.dyd-links-input { width:100%; min-height:116px; resize:vertical; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:8px 10px; font:inherit; font-size:12px; line-height:18px; margin-top:6px; }
.dyd-links-input:focus { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.dyd-links-meta { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-top:8px; }
.dyd-options { display:flex; flex-wrap:wrap; gap:14px; align-items:center; margin-top:10px; }
.dyd-options label { display:flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12px; }
.dyd-options input[type=number] { width:88px; border:1px solid var(--dsw-alias-border-l1); border-radius:6px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:5px 6px; font:inherit; }
.dyd-collect-bar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-top:10px; }
.dyd-progress { height:5px; border-radius:999px; background:var(--dsw-alias-bg-layer-2); overflow:hidden; margin-top:10px; }
.dyd-progress-bar { height:100%; background:var(--dsw-alias-brand-primary); border-radius:999px; transition:width .2s ease; }
.dyd-comment-card { display:flex; flex-direction:column; gap:10px; }
.dyd-comment-card-error { border-color:var(--dsw-alias-state-error-primary); }
.dyd-comment-card-head { display:flex; gap:10px; align-items:flex-start; }
.dyd-comment-card-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:5px; }
.dyd-comment-card-actions { flex:none; }
.dyd-comment-empty { margin-top:2px; }
.dyd-comments { display:flex; flex-direction:column; gap:10px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; }
.dyd-comment-preview { margin-top:6px; }
.dyd-comment-toggle { border:0; padding:0; background:none; color:var(--dsw-alias-brand-primary); font:inherit; font-size:11px; cursor:pointer; text-align:left; }
.dyd-comment-toggle:hover { text-decoration:underline; }
.dyd-comment-preview-body { margin-top:6px; }
.dyd-comment { border-left:2px solid var(--dsw-alias-border-l2); padding-left:10px; }
.dyd-comment-head { display:flex; gap:8px; flex-wrap:wrap; align-items:baseline; }
.dyd-comment p { margin:3px 0 0; word-break:break-word; }
.dyd-replies { display:flex; flex-direction:column; gap:5px; margin-top:6px; }
.dyd-reply { padding:6px 9px; border-radius:6px; background:var(--dsw-alias-bg-layer-2); font-size:12px; }
.dyd-reply-head { display:flex; gap:8px; flex-wrap:wrap; align-items:baseline; }
.dyd-reply p { margin:2px 0 0; word-break:break-word; }
.dyd-like { color:var(--dsw-alias-brand-primary); font-variant-numeric:tabular-nums; font-size:11px; }
.dyd-usage-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(196px, 1fr)); gap:8px; margin-top:10px; }
.dyd-usage-card { display:flex; flex-direction:column; gap:6px; padding:10px; border:1px solid var(--dsw-alias-border-l1); border-radius:9px; background:var(--dsw-alias-bg-layer-2); }
.dyd-usage-head { display:flex; align-items:center; justify-content:space-between; gap:6px; }
.dyd-usage-nums { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
.dyd-usage-nums .dyd-stat { padding:6px; background:var(--dsw-alias-bg-base); }
.dyd-form-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px; }
.dyd-field-wide { grid-column:1 / -1; }
.dyd-keys-result { display:flex; flex-direction:column; gap:4px; margin-top:8px; }
.dyd-field { display:flex; flex-direction:column; gap:4px; }
.dyd-field-label { font-size:11px; color:var(--dsw-alias-label-secondary); }
.dyd-field input { width:100%; border:1px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:7px 8px; font:inherit; }
.dyd-field-hint { font-size:10px; color:var(--dsw-alias-label-secondary); }
.dyd-form-actions { display:flex; align-items:center; gap:10px; margin-top:10px; flex-wrap:wrap; }
.dyd-inline-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.dyd-kv { display:flex; gap:10px; padding:5px 0; border-bottom:1px solid var(--dsw-alias-border-l1); font-size:12px; }
.dyd-kv:last-child { border-bottom:0; }
.dyd-kv > span { flex:none; width:80px; color:var(--dsw-alias-label-secondary); }
.dyd-kv code { flex:1; min-width:0; word-break:break-all; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; }
.dyd-toast { position:sticky; top:0; z-index:2; border-radius:8px; padding:8px 10px; font-size:12px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-overlay); box-shadow:0 2px 8px rgba(0,0,0,.08); }
.dyd-toast-success { color:var(--dsw-alias-state-success-primary); }
.dyd-toast-error { color:var(--dsw-alias-state-error-primary); }
@media (max-width: 767px) { .dyd-usage-grid { grid-template-columns:1fr; } }
@media (max-width: 560px) {
  .dyd-stats { grid-template-columns:repeat(3, minmax(0,1fr)); }
  .dyd-form-grid { grid-template-columns:1fr; }
  .dyd-video-head, .dyd-comment-card-head { flex-wrap:wrap; }
  .dyd-history-row { align-items:flex-start; flex-direction:column; }
  .dyd-history-actions { align-self:flex-end; }
  .dyd-search-line { flex-direction:column; }
  .dyd-tabs { flex-wrap:wrap; }
}
`

    function Panel(props) {
      const { t } = props
      const [tab, setTab] = useState('keyword')
      const [status, setStatus] = useState(null)
      // Unknown status must not warn: only a loaded status that says "no key" does.
      const authorReady = status === null ? true : status?.settings?.hasAuthorKey === true
      const [toast, setToast] = useState(null)
      const [error, setError] = useState('')
      const toastTimer = useRef(null)

      const notify = (message, tone = 'success') => {
        if (toastTimer.current !== null) clearTimeout(toastTimer.current)
        setToast({ message, tone })
        toastTimer.current = setTimeout(() => setToast(null), 3200)
      }
      useEffect(() => () => { if (toastTimer.current !== null) clearTimeout(toastTimer.current) }, [])

      const refresh = async () => {
        setError('')
        try { setStatus(await request('/status')) }
        catch (cause) { setError(cause.message) }
      }

      useEffect(() => { void refresh() }, [])
      useEffect(() => {
        if (tab !== 'settings') return undefined
        const timer = setInterval(() => { void refresh() }, 60_000)
        return () => clearInterval(timer)
      }, [tab])

      return h('section', { className: 'dyd-root', 'aria-label': t('title') },
        h('style', null, CSS),
        h('div', { className: 'dyd-header' },
          h('div', null,
            h('h2', { className: 'dyd-title' }, t('title')),
            h('p', { className: 'dyd-subtitle' }, t('subtitle')))),
        toast === null ? null : h('div', { className: `dyd-toast dyd-toast-${toast.tone}`, role: 'status', 'aria-live': 'polite' }, toast.message),
        error === '' ? null : h('div', { className: 'dyd-error' }, error),
        h('div', { className: 'dyd-tabs', role: 'tablist' },
          [['keyword', t('tabKeyword')], ['link', t('tabLink')], ['comments', t('tabComments')], ['settings', t('tabSettings')]].map(([key, label]) => h('button', {
            key, type: 'button', role: 'tab', 'aria-selected': tab === key, 'aria-controls': `dyd-tab-${key}`,
            className: `dyd-tab${tab === key ? ' is-active' : ''}`, onClick: () => setTab(key),
          }, label))),
        h('div', { role: 'tabpanel', id: 'dyd-tab-keyword', hidden: tab !== 'keyword' },
          h(KeywordTab, { t, notify, authorReady })),
        h('div', { role: 'tabpanel', id: 'dyd-tab-link', hidden: tab !== 'link' },
          h(LinkTab, { t, notify, authorReady })),
        h('div', { role: 'tabpanel', id: 'dyd-tab-comments', hidden: tab !== 'comments' },
          h(CommentsTab, { t, notify })),
        h('div', { role: 'tabpanel', id: 'dyd-tab-settings', hidden: tab !== 'settings' },
          h(SettingsTab, { t, status, active: tab === 'settings', notify, refresh })))
    }

    /** Full-page shell for the sidebar-selected main panel. */
    function DouyinPage(props) {
      return h('div', { className: 'dyd-page' },
        h('div', { className: 'dyd-page-scroll' },
          h('div', { className: 'dyd-page-content' },
            h(Panel, props))))
    }

    /** Monochrome sidebar glyph; inherits the row's active/idle color. */
    function DouyinIcon({ size = 20 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
        h('path', { d: 'M14 4v10.2a3 3 0 1 1-2-2.83' }),
        h('path', { d: 'M14 4c.6 2.1 2.1 3.3 4.2 3.5' }),
        h('path', { d: 'M6 20v-3.5M10 20v-6' }))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'douyin-insight: locale')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'douyin-insight',
          locale: NS,
        }, DouyinPage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'douyin-insight',
          order: 5,
          label: () => t('nav'),
          locale: NS,
        }, DouyinIcon))
      },
    }
  },
})
