# Gateway contract

The plugin uses one HTTP gateway. Its base URL and four endpoint keys are
editable in the panel's Settings tab, so a different compatible deployment
can be used.

The gateway uses four separate credentials. Each endpoint reads its own
`authorization` value:

| Endpoint | Credential field |
|---|---|
| `POST /douyin/search` | search key |
| `GET /douyin/detail` | video data key |
| `GET /douyin/aweme/comments` | comment key |
| `GET /douyin/aweme/reply/comments` | comment key |
| `GET /douyin/profile` | blogger data key |
| `GET /douyin/user/post` | blogger data key |
| `POST /douyin/creator/index` | blogger data key |

Every request carries one of them:

```
authorization: <the key for that endpoint>
```

## Video detail

```
GET /douyin/detail?cid=<aweme_id>
```

Returns `{ err_no, message, data }` where `data` includes `aweme_id`, `desc`,
`create_time` (seconds), `uid`, `nickname`, `sec_uid`, `follower_count`,
`play_count`, `digg_count`, `collect_count`, `comment_count`, `share_count`,
and `video` (URLs, dimensions, duration).

## Keyword search

```
POST /douyin/search
content-type: application/json

{
  "keyword": "猫咪",
  "cursor": 0,
  "filter_selected": "{\"sort_type\":\"1\",\"publish_time\":\"7\"}",
  "search_id": ""
}
```

- `sort_type`: `1` most liked, `2` newest, omit for relevance.
- `publish_time`: `1`, `7`, `180` days; omit for any time.
- First page uses `cursor: 0` and `search_id: ""`. Later pages reuse the
  response's `data.cursor`, `data.has_more`, and `data.log_pb.impr_id` as
  `search_id`.

Response items live in `data.data[].aweme_info`; engagement numbers are under
`aweme_info.statistics`. The search payload usually reports `play_count: 0`,
so the plugin calls the detail endpoint to enrich it.

## Main comments

```
GET /douyin/aweme/comments?aweme_id=<id>&cursor=
```

Response: `data.comments[]`, `data.cursor`, `data.has_more`, `data.total`.
Each comment has `cid`, `text`, `digg_count`, `create_time`, `user`, and
`reply_comment_total`.

## Replies

```
GET /douyin/aweme/reply/comments?aweme_id=<id>&comment_id=<cid>&cursor=0
```

Response shape matches main comments; `has_more` and `cursor` continue paging.

## Blogger profile

```
GET /douyin/profile?sec_uid=<sec_uid>
```

Returns the creator payload for that account (follower count, signature, avatar,
and so on) in `data`. The payload is large (~14 KB with signed image URLs and
embedded JSON strings), so the plugin keeps only sec_uid, uid, nickname,
unique_id, signature, avatar, followers, following, works, total likes, region
and the series/mix counters.

The gateway authorises keys per endpoint: calling `/douyin/profile` with the
video data key answers `err_no: 1` and `400: authorization 无权限访问此接口`.
This endpoint group therefore needs the dedicated blogger data key. Without it
the plugin refuses a creator batch up front (code `author_key_missing`) instead
of turning every creator into a failed row. `GET /douyin/user/post` (the
creator's video list) and `POST /douyin/creator/index` read the same key.

The plugin de-duplicates by `sec_uid` and reuses a stored profile for 30 minutes,
so one keyword search that returns 50 videos from one account spends one call.

## Remaining quota

```
GET /tool/authorization/count?name=<api key>
```

The gateway's `name` value is the key itself. The response is
`{ "err_no": 0, "message": "success", "data": "16656" }`; `data` is the
remaining call balance. The request does not consume a call. The plugin shows
this balance in Settings and keeps its own successful-call counters locally.

## Known error

When the shared demo key is exhausted the gateway answers HTTP 400 with:

```json
{ "detail": "调用次数已达到上线，请联系管理员" }
```

Replace the key in the plugin settings.
