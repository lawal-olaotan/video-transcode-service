import { S3Event } from 'aws-lambda';
import {CreateJobCommand, CreateJobCommandInput, MediaConvertClient} from "@aws-sdk/client-mediaconvert";

interface MediaConvertBucketPayload {
  bucketName: string;
  objectKey: string;
  awsRegion: string;
}

export const handler = async (event: S3Event): Promise<void> => {

  let mediaConvertMetaData: MediaConvertBucketPayload [] = [];

  for (const record of event.Records) {
    const awsRegion = record.awsRegion;
    const bucketName = record.s3.bucket.name;
    const objectKey = record.s3.object.key;

    mediaConvertMetaData.push({
      bucketName,
      objectKey,
      awsRegion
    })

  }

  if(mediaConvertMetaData.length  === 0) {
    console.error("No records found in the S3 event.");
    return;
  }

  const isSingleRegion = mediaConvertMetaData.every((record, _, arr) => record.awsRegion === arr[0]?.awsRegion);

  if (!isSingleRegion) {
    console.error("Records from multiple regions found. This is not supported.");
    return;
  }

  const awsRegion = mediaConvertMetaData[0]?.awsRegion as string;

  const client = new MediaConvertClient({ region:awsRegion});

  const ROLE_ARN = process.env.MEDIACONVERT_ROLE_ARN;
  if (!ROLE_ARN) throw new Error("MEDIACONVERT_ROLE_ARN is not set");

  for (const record of mediaConvertMetaData) {
    const { bucketName, objectKey } = record;
    const inputFilePath = `s3://${bucketName}/${objectKey}`;

    // extract video id from object key
    // key format: videos/{videoId}.mp4
    const videoId = objectKey.split('/').pop()?.split('.')[0];

    if (!videoId) {
      console.error(`Could not extract videoId from object key: ${objectKey}`);
      continue;
    }

    const destinationPath = `s3://${bucketName}/output/${videoId}/`;

    const params = {
      Role: ROLE_ARN,
      Settings: {
        Inputs: [
          {
            FileInput: inputFilePath,
            AudioSelectors: {
              "Audio Selector 1": { DefaultSelection: "DEFAULT" }
            },
            VideoSelector: {},
            TimecodeSource: "ZEROBASED"
          }
        ],
        OutputGroups: [
          {
            Name: "HLS",
            OutputGroupSettings: {
              Type: "HLS_GROUP_SETTINGS",
              HlsGroupSettings: {
                Destination: destinationPath,
                SegmentLength: 6,
                MinSegmentLength: 0,
                ManifestDurationFormat: "INTEGER",
                SegmentControl: "SEGMENTED_FILES",
                DirectoryStructure: "SINGLE_DIRECTORY"
              }
            },
            Outputs: [
              {
                NameModifier: "_1080p",
                ContainerSettings: { Container: "M3U8", M3u8Settings: {} },
                VideoDescription: {
                  Width: 1920,
                  Height: 1080,
                  ScalingBehavior: "DEFAULT",
                  CodecSettings: {
                    Codec: "H_264",
                    H264Settings: {
                      RateControlMode: "QVBR",
                      QvbrSettings: { QvbrQualityLevel: 8 },
                      MaxBitrate: 5000000,
                      QualityTuningLevel: "SINGLE_PASS",
                      SceneChangeDetect: "TRANSITION_DETECTION",
                      GopSize: 2,
                      GopSizeUnits: "SECONDS",
                      CodecProfile: "HIGH",
                      CodecLevel: "AUTO"
                    }
                  }
                },
                AudioDescriptions: [
                  {
                    AudioSourceName: "Audio Selector 1",
                    CodecSettings: {
                      Codec: "AAC",
                      AacSettings: {
                        Bitrate: 128000,
                        CodingMode: "CODING_MODE_2_0",
                        SampleRate: 48000
                      }
                    }
                  }
                ]
              },
              {
                NameModifier: "_720p",
                ContainerSettings: { Container: "M3U8", M3u8Settings: {} },
                VideoDescription: {
                  Width: 1280,
                  Height: 720,
                  ScalingBehavior: "DEFAULT",
                  CodecSettings: {
                    Codec: "H_264",
                    H264Settings: {
                      RateControlMode: "QVBR",
                      QvbrSettings: { QvbrQualityLevel: 7 },
                      MaxBitrate: 3000000,
                      QualityTuningLevel: "SINGLE_PASS",
                      SceneChangeDetect: "TRANSITION_DETECTION",
                      GopSize: 2,
                      GopSizeUnits: "SECONDS",
                      CodecProfile: "MAIN",
                      CodecLevel: "AUTO"
                    }
                  }
                },
                AudioDescriptions: [
                  {
                    AudioSourceName: "Audio Selector 1",
                    CodecSettings: {
                      Codec: "AAC",
                      AacSettings: {
                        Bitrate: 128000,
                        CodingMode: "CODING_MODE_2_0",
                        SampleRate: 48000
                      }
                    }
                  }
                ]
              },
              {
                NameModifier: "_360p",
                ContainerSettings: { Container: "M3U8", M3u8Settings: {} },
                VideoDescription: {
                  Width: 640,
                  Height: 360,
                  ScalingBehavior: "DEFAULT",
                  CodecSettings: {
                    Codec: "H_264",
                    H264Settings: {
                      RateControlMode: "QVBR",
                      QvbrSettings: { QvbrQualityLevel: 6 },
                      MaxBitrate: 1000000,
                      QualityTuningLevel: "SINGLE_PASS",
                      SceneChangeDetect: "TRANSITION_DETECTION",
                      GopSize: 2,
                      GopSizeUnits: "SECONDS",
                      CodecProfile: "MAIN",
                      CodecLevel: "AUTO"
                    }
                  }
                },
                AudioDescriptions: [
                  {
                    AudioSourceName: "Audio Selector 1",
                    CodecSettings: {
                      Codec: "AAC",
                      AacSettings: {
                        Bitrate: 96000,
                        CodingMode: "CODING_MODE_2_0",
                        SampleRate: 48000
                      }
                    }
                  }
                ]
              }
            ]
          }
        ]
      }
    };
    await client.send(new CreateJobCommand(params as CreateJobCommandInput));
  }
};



